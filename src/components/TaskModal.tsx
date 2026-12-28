import React, { useState } from 'react';
import { Task, Section, TaskPriority, TaskStatus, Subtask, Project } from '../types';
import { assigneeFields, sendTaskNotices, taskAssignees } from '../services/taskAssignService';
import { useAuth } from '../context/AuthContext';
import { updateTask, deleteTask } from '../services/firestoreService';
import { 
  X, 
  Trash2, 
  Calendar, 
  User as UserIcon, 
  Flag, 
  CheckSquare, 
  Plus, 
  CheckCircle2, 
  Circle,
  Tag,
  Users
} from 'lucide-react';

interface TaskModalProps {
  task: Task | null;
  project: Project;
  sections: Section[];
  onClose: () => void;
}

export const TaskModal: React.FC<TaskModalProps> = ({ 
  task, 
  project,
  sections, 
  onClose 
}) => {
  const { usersList, userProfile } = useAuth();
  
  if (!task) return null;

  const [title, setTitle] = useState(task.title);
  const [description, setDescription] = useState(task.description || '');
  const [status, setStatus] = useState<TaskStatus>(task.status);
  const [priority, setPriority] = useState<TaskPriority>(task.priority);
  const [deadline, setDeadline] = useState(task.deadline || '');
  const [sectionId, setSectionId] = useState(task.sectionId);
  const [assigneeIds, setAssigneeIds] = useState<string[]>(taskAssignees(task));
  const [multiAssign, setMultiAssign] = useState(!!task.multiAssign);
  const [subtasks, setSubtasks] = useState<Subtask[]>(task.subtasks || []);
  const [newSubtaskTitle, setNewSubtaskTitle] = useState('');
  const [saving, setSaving] = useState(false);

  // Řešitelé jen z členů projektu (vlastník vždy); už přiřazený zůstane v nabídce, i když z projektu odešel
  const memberIds = new Set([project.ownerId, ...(project.members || []), ...assigneeIds]);
  const assignableUsers = usersList
    .filter(u => memberIds.has(u.uid))
    .sort((a, b) => (a.displayName || '').localeCompare(b.displayName || '', 'cs'));

  const toggleAssignee = (uid: string) => {
    setAssigneeIds(prev => prev.includes(uid)
      ? prev.filter(x => x !== uid)
      : multiAssign ? [...prev, uid] : [uid]);
  };
  const changeMulti = (on: boolean) => {
    setMultiAssign(on);
    if (!on && assigneeIds.length > 1) setAssigneeIds(assigneeIds.slice(0, 1));
  };

  const handleSave = async () => {
    if (!title.trim()) return;
    setSaving(true);
    try {
      await updateTask(task.id, {
        title: title.trim(),
        description: description.trim(),
        status,
        priority,
        deadline: deadline || undefined,
        sectionId,
        ...assigneeFields(assigneeIds),
        multiAssign,
        subtasks
      } as unknown as Partial<Task>);
      // Komu úkol nově přidělil někdo jiný, dostane upozornění
      const before = taskAssignees(task);
      const added = assigneeIds.filter(id => !before.includes(id));
      if (userProfile && added.length > 0) {
        sendTaskNotices(userProfile, added, usersList, { title: title.trim(), project, action: 'assigned' })
          .catch(err => console.warn('Upozornění k úkolu se nepodařilo poslat:', err));
      }
      onClose();
    } catch (err) {
      console.error(err);
      alert('Chyba při ukládání úkolu.');
    } finally {
      setSaving(false);
    }
  };

  // Smazat úkol smí jen ten, kdo ho založil (u starších úkolů bez záznamu zakladatel projektu)
  const canDelete = !!userProfile && (task.createdBy ?? project.ownerId) === userProfile.uid;

  const handleDelete = async () => {
    if (!canDelete) return;
    if (!window.confirm('Opravdu si přejete smazat tento úkol?')) return;
    try {
      await deleteTask(task.id);
      onClose();
    } catch (err) {
      console.error(err);
      alert('Chyba při mazání úkolu.');
    }
  };

  const handleAddSubtask = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newSubtaskTitle.trim()) return;
    const newSub: Subtask = {
      id: 'sub_' + Date.now(),
      title: newSubtaskTitle.trim(),
      completed: false
    };
    setSubtasks([...subtasks, newSub]);
    setNewSubtaskTitle('');
  };

  const handleToggleSubtask = (id: string) => {
    setSubtasks(subtasks.map(st => st.id === id ? { ...st, completed: !st.completed } : st));
  };

  const handleDeleteSubtask = (id: string) => {
    setSubtasks(subtasks.filter(st => st.id !== id));
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-sm p-4">
      <div className="bg-white rounded-2xl shadow-xl border border-slate-200 w-full max-w-2xl max-h-[90vh] flex flex-col overflow-hidden animate-in fade-in duration-150">
        
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-100 bg-slate-50/50">
          <div className="flex items-center gap-2 text-xs font-medium text-slate-500 uppercase tracking-wider">
            <span>Detail úkolu</span>
          </div>
          <div className="flex items-center gap-2">
            {canDelete && (
              <button
                onClick={handleDelete}
                className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition cursor-pointer"
                title="Smazat úkol"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            )}
            <button
              onClick={onClose}
              className="p-1.5 text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded-lg transition cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Modal Body */}
        <div className="p-6 overflow-y-auto space-y-6 flex-1">
          {/* Title */}
          <div>
            <label className="block text-xs font-semibold text-slate-500 uppercase mb-1">
              Název úkolu *
            </label>
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Např. Připravit podklady..."
              className="w-full text-lg font-bold px-3 py-2 border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500 text-slate-800"
              required
            />
          </div>

          {/* Grid fields: Status, Priority, Section, Assignee */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {/* Status */}
            <div>
              <label className="flex items-center gap-1.5 text-xs font-semibold text-slate-500 mb-1.5">
                <CheckCircle2 className="w-3.5 h-3.5" />
                Stav úkolu
              </label>
              <select
                value={status}
                onChange={(e) => setStatus(e.target.value as TaskStatus)}
                className="w-full text-sm bg-white px-3 py-2 border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
              >
                <option value="todo">K udělení (To Do)</option>
                <option value="in_progress">Probíhá (In Progress)</option>
                <option value="done">Hotovo (Done)</option>
              </select>
            </div>

            {/* Priority */}
            <div>
              <label className="flex items-center gap-1.5 text-xs font-semibold text-slate-500 mb-1.5">
                <Flag className="w-3.5 h-3.5" />
                Priorita
              </label>
              <select
                value={priority}
                onChange={(e) => setPriority(e.target.value as TaskPriority)}
                className="w-full text-sm bg-white px-3 py-2 border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
              >
                <option value="low">Nízká</option>
                <option value="medium">Střední</option>
                <option value="high">Vysoká</option>
              </select>
            </div>

            {/* Section */}
            <div>
              <label className="flex items-center gap-1.5 text-xs font-semibold text-slate-500 mb-1.5">
                <Tag className="w-3.5 h-3.5" />
                Sekce
              </label>
              <select
                value={sectionId}
                onChange={(e) => setSectionId(e.target.value)}
                className="w-full text-sm bg-white px-3 py-2 border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
              >
                {sections.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </div>

            {/* Řešitelé */}
            <div className="sm:col-span-2">
              <div className="flex flex-wrap items-center justify-between gap-2 mb-1.5">
                <label className="flex items-center gap-1.5 text-xs font-semibold text-slate-500">
                  <UserIcon className="w-3.5 h-3.5" />
                  Kdo úkol dělá {assigneeIds.length === 0 && <span className="font-normal text-amber-700">(zatím volné – může si ho vzít kdokoliv z projektu)</span>}
                </label>
                <label className="flex items-center gap-1.5 text-xs text-slate-600 cursor-pointer">
                  <input type="checkbox" checked={multiAssign} onChange={(e) => changeMulti(e.target.checked)} />
                  <Users className="w-3.5 h-3.5 text-slate-400" />
                  Může si ho vzít víc lidí
                </label>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {assignableUsers.map((u) => {
                  const on = assigneeIds.includes(u.uid);
                  return (
                    <button
                      key={u.uid}
                      type="button"
                      onClick={() => toggleAssignee(u.uid)}
                      className={`flex items-center gap-1.5 px-2.5 py-1 rounded-full border text-xs font-semibold transition cursor-pointer ${
                        on ? 'bg-blue-600 border-blue-600 text-white' : 'bg-white border-slate-200 text-slate-600 hover:border-slate-300'
                      }`}
                    >
                      <span className={`w-4 h-4 rounded-full flex items-center justify-center text-[9px] uppercase font-bold ${on ? 'bg-white text-blue-700' : 'bg-slate-200 text-slate-600'}`}>
                        {(u.displayName || u.email)[0]}
                      </span>
                      {u.displayName || u.email}{u.uid === userProfile?.uid && ' (já)'}
                    </button>
                  );
                })}
                {assignableUsers.length === 0 && <span className="text-xs text-slate-400">Projekt zatím nemá další členy.</span>}
              </div>
            </div>

            {/* Deadline */}
            <div className="sm:col-span-2">
              <label className="flex items-center gap-1.5 text-xs font-semibold text-slate-500 mb-1.5">
                <Calendar className="w-3.5 h-3.5" />
                Termín (Deadline)
              </label>
              <input
                type="date"
                value={deadline}
                onChange={(e) => setDeadline(e.target.value)}
                className="w-full text-sm bg-white px-3 py-2 border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
            </div>
          </div>

          {/* Description */}
          <div>
            <label className="block text-xs font-semibold text-slate-500 uppercase mb-1">
              Popis úkolu
            </label>
            <textarea
              rows={3}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Doplňte podrobnosti o úkolu..."
              className="w-full text-sm px-3 py-2 border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
          </div>

          {/* Subtasks */}
          <div>
            <div className="flex items-center justify-between mb-2">
              <label className="text-xs font-semibold text-slate-500 uppercase">
                Podúkoly ({subtasks.filter(s => s.completed).length}/{subtasks.length})
              </label>
            </div>

            {/* Subtask list */}
            <div className="space-y-1.5 mb-3">
              {subtasks.map((st) => (
                <div
                  key={st.id}
                  className="flex items-center justify-between p-2 rounded-lg bg-slate-50 hover:bg-slate-100/70 border border-slate-200/60 transition group"
                >
                  <div
                    onClick={() => handleToggleSubtask(st.id)}
                    className="flex items-center gap-2.5 cursor-pointer flex-1"
                  >
                    {st.completed ? (
                      <CheckCircle2 className="w-4 h-4 text-emerald-600 flex-shrink-0" />
                    ) : (
                      <Circle className="w-4 h-4 text-slate-300 flex-shrink-0" />
                    )}
                    <span className={`text-sm ${st.completed ? 'line-through text-slate-400' : 'text-slate-700'}`}>
                      {st.title}
                    </span>
                  </div>
                  <button
                    onClick={() => handleDeleteSubtask(st.id)}
                    className="opacity-0 group-hover:opacity-100 p-1 text-slate-400 hover:text-rose-600 rounded cursor-pointer transition"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>

            {/* Add subtask */}
            <form onSubmit={handleAddSubtask} className="flex gap-2">
              <input
                type="text"
                placeholder="Přidat podúkol..."
                value={newSubtaskTitle}
                onChange={(e) => setNewSubtaskTitle(e.target.value)}
                className="flex-1 text-xs px-3 py-1.5 border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
              <button
                type="submit"
                disabled={!newSubtaskTitle.trim()}
                className="px-3 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg text-xs font-semibold flex items-center gap-1 cursor-pointer disabled:opacity-50"
              >
                <Plus className="w-3.5 h-3.5" />
                Přidat
              </button>
            </form>
          </div>
        </div>

        {/* Footer */}
        <div className="flex items-center justify-end gap-2 px-6 py-4 border-t border-slate-100 bg-slate-50/50">
          <button
            onClick={onClose}
            className="px-4 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-200/70 rounded-xl transition cursor-pointer"
          >
            Zrušit
          </button>
          <button
            onClick={handleSave}
            disabled={saving || !title.trim()}
            className="px-5 py-2 text-xs font-semibold bg-blue-600 hover:bg-blue-700 text-white rounded-xl shadow-sm transition cursor-pointer disabled:opacity-50"
          >
            {saving ? 'Ukládám...' : 'Uložit změny'}
          </button>
        </div>
      </div>
    </div>
  );
};
