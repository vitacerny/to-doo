// Sdílení nabídky termínů náhradní hodiny se studentem (např. přes WhatsApp).
// Vytvoří obrázek (PNG) se seznamem očíslovaných možností + textovou verzi.

export interface ShareBlock {
  dayLabel: string; // např. "středa 2. 12."
  startMin: number;
  endMin: number;
  allowedPlaces: ('library' | 'office')[];
}

export interface ShareOptionsInput {
  subject: string; // předmět zrušené hodiny (např. "M")
  originalDate: Date; // datum zrušené hodiny
  durationMin: number; // délka náhradní hodiny
  blocks: ShareBlock[];
}

const toTime = (min: number) =>
  `${Math.floor(min / 60)}:${String(min % 60).padStart(2, '0')}`;

const placeLabel = (places: ('library' | 'office')[]) => {
  if (places.includes('library') && places.includes('office')) return 'knihovna nebo kancl';
  return places.includes('office') ? 'kancl' : 'knihovna';
};

const formatShortDate = (d: Date) => `${d.getDate()}. ${d.getMonth() + 1}.`;

/** Popis jedné možnosti, např. "středa 2. 12. – kdykoli mezi 14:00 a 17:00" */
const describeBlock = (b: ShareBlock, durationMin: number) => {
  const latestStart = b.endMin - durationMin;
  const time = latestStart <= b.startMin
    ? `${toTime(b.startMin)} – ${toTime(b.endMin)}`
    : `začátek mezi ${toTime(b.startMin)} a ${toTime(latestStart)}`;
  return { day: b.dayLabel, time, place: placeLabel(b.allowedPlaces) };
};

export const buildShareText = (input: ShareOptionsInput): string => {
  const usable = input.blocks.filter(b => b.endMin - b.startMin >= input.durationMin);
  const lines = usable.map((b, i) => {
    const d = describeBlock(b, input.durationMin);
    return `${i + 1}) ${d.day}: ${d.time} (${d.place})`;
  });
  return [
    `Ahoj, hodina ${input.subject} z ${formatShortDate(input.originalDate)} odpadá. Kdy by se ti hodila náhrada (${input.durationMin} min)?`,
    '',
    ...lines,
    '',
    'Napiš mi prosím číslo možnosti (a případně čas začátku). Díky!'
  ].join('\n');
};

const buildShareImage = async (input: ShareOptionsInput): Promise<Blob> => {
  const usable = input.blocks.filter(b => b.endMin - b.startMin >= input.durationMin);
  const scale = 2;
  const width = 540;
  const pad = 28;
  const rowH = 74;
  const headerH = 120;
  const footerH = 70;
  const height = headerH + usable.length * (rowH + 10) + footerH;

  const canvas = document.createElement('canvas');
  canvas.width = width * scale;
  canvas.height = height * scale;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas není dostupný');
  ctx.scale(scale, scale);

  const font = (weight: number, size: number) =>
    `${weight} ${size}px "Segoe UI", system-ui, -apple-system, Roboto, sans-serif`;

  // Pozadí
  ctx.fillStyle = '#f8fafc';
  ctx.fillRect(0, 0, width, height);

  // Hlavička
  ctx.fillStyle = '#4f46e5';
  ctx.fillRect(0, 0, width, headerH - 20);
  ctx.fillStyle = '#ffffff';
  ctx.font = font(800, 22);
  ctx.fillText('Náhradní hodina – vyber termín', pad, 44);
  ctx.font = font(500, 15);
  ctx.fillText(
    `Za hodinu ${input.subject} z ${formatShortDate(input.originalDate)} · délka ${input.durationMin} min`,
    pad,
    74
  );

  // Možnosti
  let y = headerH;
  usable.forEach((b, i) => {
    const d = describeBlock(b, input.durationMin);
    // karta
    ctx.fillStyle = '#ffffff';
    ctx.strokeStyle = '#e2e8f0';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.roundRect(pad, y, width - pad * 2, rowH, 14);
    ctx.fill();
    ctx.stroke();

    // číslo
    ctx.fillStyle = '#4f46e5';
    ctx.beginPath();
    ctx.arc(pad + 30, y + rowH / 2, 17, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.font = font(800, 16);
    ctx.textAlign = 'center';
    ctx.fillText(String(i + 1), pad + 30, y + rowH / 2 + 6);
    ctx.textAlign = 'left';

    // text
    const tx = pad + 62;
    ctx.fillStyle = '#0f172a';
    ctx.font = font(800, 16);
    const day = d.day.charAt(0).toUpperCase() + d.day.slice(1);
    ctx.fillText(day, tx, y + 28);
    ctx.fillStyle = '#4338ca';
    ctx.font = font(600, 14);
    ctx.fillText(d.time, tx, y + 49);
    ctx.fillStyle = '#64748b';
    ctx.font = font(500, 12);
    ctx.fillText(d.place, tx, y + 65);

    y += rowH + 10;
  });

  // Patička
  ctx.fillStyle = '#475569';
  ctx.font = font(600, 14);
  ctx.fillText('Napiš mi prosím číslo možnosti (a případně čas).', pad, y + 30);

  return new Promise((resolve, reject) => {
    canvas.toBlob(blob => (blob ? resolve(blob) : reject(new Error('Nepodařilo se vytvořit obrázek'))), 'image/png');
  });
};

/**
 * Nasdílí možnosti termínů. Na mobilu otevře systémové sdílení (WhatsApp apod.) s obrázkem;
 * jinde obrázek stáhne a text zkopíruje do schránky. Vrací zprávu pro uživatele.
 */
export const shareCompensationOptions = async (input: ShareOptionsInput): Promise<string> => {
  const text = buildShareText(input);
  const blob = await buildShareImage(input);
  const fileName = `nahradni-hodina-${input.subject}-${input.originalDate.getDate()}-${input.originalDate.getMonth() + 1}.png`;
  const file = new File([blob], fileName, { type: 'image/png' });

  // 1) Systémové sdílení se souborem (mobil – WhatsApp, Messenger, ...)
  if (typeof navigator !== 'undefined' && navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file], text });
      return '';
    } catch (err) {
      if ((err as DOMException)?.name === 'AbortError') return ''; // uživatel sdílení zavřel
      // jinak zkusíme záložní cestu
    }
  }

  // 2) Záloha: stáhnout obrázek + zkopírovat text
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);

  let copied = false;
  try {
    await navigator.clipboard.writeText(text);
    copied = true;
  } catch {
    // schránka nemusí být dostupná
  }
  return copied
    ? 'Obrázek s možnostmi se stáhl a text je zkopírovaný ve schránce – můžete ho vložit do WhatsAppu.'
    : 'Obrázek s možnostmi se stáhl – pošlete ho studentovi přes WhatsApp.';
};
