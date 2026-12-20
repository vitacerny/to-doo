# Pokyny pro Claude v projektu to-doo

## Commit a push
- Každou hotovou změnu (build prošel) hned commitni a pushni na GitHub (`origin/main`), bez ptaní. V odpovědi jen uveď hash commitu.
- Necommituj cizí soubory, které nejsou součástí změny (např. `rules*.docx` v kořeni repozitáře).

## Další pravidla
- Pravidla Firestore (`firestore.rules`) publikuje uživatel ručně v konzoli Firebase – při každé jejich změně mu to připomeň.
- Změny viditelné i pro členy rodiny (ne jen admina) přidej jako novinku do `src/data/whatsNew.ts` (případně s `audience`) a v závěru napiš, komu se ukáže.
- Komunikace s uživatelem je česky.
