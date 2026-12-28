import React, { useState } from 'react';
import { Project, Section, Task } from '../types';
import { KanbanBoard } from './KanbanBoard';
import { Timeline } from './Timeline';
import { SectionManager } from './SectionManager';
import { MemberManager } from './MemberManager';
import { TaskModal } from './TaskModal';
import { 
  ArrowLeft, 
  LayoutDashboard, 
  Calendar, 
  Layers, 
  Plus, 
  CheckCircle, 
  RotateCcw,
  Users
} from 'lucide-react';
import { createTask, setProjectDone } from '../services/firestoreService';
import { auth } from '../firebase';

interface ProjectDetailProps {
  project: Project;
  tasks: Task[];
  sections: Section[];
  onBack: () => void;
}

export const ProjectDetail: React.FC<ProjectDetailProps> = ({
  project,
  tasks,
  sections,
  onBack
}) => {
  const [activeTab, setActiveTab] = useState<'kanban' | 'timeline'>('kanban');
  const [showSectionManager, setShowSectionManager] = useState(false);
  const [showMemberManager, setShowMemberManager] = useState(false);
  const [selectedTask, setSelectedTask] = useState<Task | null>(null);

  // Stats
  const totalTasks = tasks.length;
  const doneTasks = tasks.filter((t) => t.status === 'done').length;
  const progressPercent = totalTasks > 0 ? Math.round((doneTasks / totalTasks) * 100) : 0;

  // Uzavřít projekt (a vrátit ho zpátky) smí jen ten, kdo ho založil
  const isOwner = project.ownerId === auth.currentUser?.uid;
  const allDone = totalTasks > 0 && doneTasks === totalTasks;
  const [closing, setClosing] = useState(false);
  const handleToggleDone = async () => {
    const left = totalTasks - doneTasks;
    if (!project.done && left > 0 && !window.confirm(`V projektu zbývají nedokončené úkoly (${left}). Opravdu ho označit jako hotový?`)) return;
    setClosing(true);
    try {
      await setProjectDone(project.id, !project.done);
    } catch (err) {
      console.error(err);
      alert('Změna se nepodařila: ' + (err instanceof Error ? err.message : String(err)));
    } finally {
      setClosing(false);
    }
  };

  const handleCreateNewTask = async () => {
    const defaultSectionId = sections[0]?.id || 'general';
    const docRef = await createTask({
      projectId: project.id,
      sectionId: defaultSectionId,
      title: 'Nový úkol',
      description: '',
      status: 'todo',
      priority: 'medium',
      order: tasks.length,
      subtasks: []
    });

    // Open created task directly in modal
    setSelectedTask({
      id: docRef.id,
      projectId: project.id,
      sectionId: defaultSectionId,
      title: 'Nový úkol',
      description: '',
      status: 'todo',
      priority: 'medium',
      order: tasks.length,
      subtasks: [],
      createdBy: auth.currentUser?.uid,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    });
  };

  return (
    <div className="flex flex-col min-h-[calc(100vh-64px)] p-6 max-w-7xl mx-auto w-full">
      {/* Top Navigation & Info */}
      <div className="flex flex-col gap-4 mb-6">
        <div className="flex items-center gap-2">
          <button
            onClick={onBack}
            className="flex items-center gap-1.5 text-xs font-semibold text-slate-500 hover:text-slate-800 transition py-1 px-2.5 rounded-lg hover:bg-slate-200/60 cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" />
            Zpět na projekty
          </button>
        </div>

        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-3">
              <h1 className="text-2xl sm:text-3xl font-extrabold text-slate-900 tracking-tight">
                {project.name}
              </h1>
              {project.done && (
                <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-700 text-xs font-bold shrink-0">
                  <CheckCircle className="w-3.5 h-3.5" />
                  Hotovo{project.doneAt ? ` ${new Date(project.doneAt).toLocaleDateString('cs-CZ')}` : ''}
                </span>
              )}
            </div>
            {project.description && (
              <p className="text-sm text-slate-500 mt-1 max-w-2xl">
                {project.description}
              </p>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            {isOwner && (
              <button
                onClick={handleToggleDone}
                disabled={closing}
                className={`flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-xl border shadow-sm transition cursor-pointer disabled:opacity-50 ${
                  !project.done && allDone
                    ? 'bg-emerald-600 border-emerald-600 text-white hover:bg-emerald-700'
                    : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50 hover:border-slate-300'
                }`}
              >
                {project.done
                  ? <><RotateCcw className="w-4 h-4 text-slate-500" /> Vrátit mezi rozdělané</>
                  : <><CheckCircle className={`w-4 h-4 ${allDone ? '' : 'text-emerald-600'}`} /> Označit projekt jako hotový</>}
              </button>
            )}

            <button
              onClick={() => setShowMemberManager(true)}
              className="flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold bg-white border border-slate-200 text-slate-700 rounded-xl hover:bg-slate-50 hover:border-slate-300 shadow-sm transition cursor-pointer"
            >
              <Users className="w-4 h-4 text-indigo-600" />
              Členové ({project.members?.length || 1})
            </button>

            <button
              onClick={() => setShowSectionManager(true)}
              className="flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold bg-white border border-slate-200 text-slate-700 rounded-xl hover:bg-slate-50 hover:border-slate-300 shadow-sm transition cursor-pointer"
            >
              <Layers className="w-4 h-4 text-blue-600" />
              Sekce ({sections.length})
            </button>

            <button
              onClick={handleCreateNewTask}
              className="flex items-center gap-1.5 px-4 py-2 text-xs font-semibold bg-blue-600 hover:bg-blue-700 text-white rounded-xl shadow-sm hover:shadow transition cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              Nový úkol
            </button>
          </div>
        </div>

        {/* Progress & Tabs bar */}
        <div className="flex flex-wrap items-center justify-between gap-4 pt-2 border-b border-slate-200 pb-4">
          {/* Tabs */}
          <div className="flex items-center gap-1 bg-slate-200/70 p-1 rounded-xl">
            <button
              onClick={() => setActiveTab('kanban')}
              className={`flex items-center gap-2 px-4 py-1.5 text-xs font-bold rounded-lg transition cursor-pointer ${
                activeTab === 'kanban'
                  ? 'bg-white text-blue-600 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <LayoutDashboard className="w-3.5 h-3.5" />
              Kanban Board
            </button>
            <button
              onClick={() => setActiveTab('timeline')}
              className={`flex items-center gap-2 px-4 py-1.5 text-xs font-bold rounded-lg transition cursor-pointer ${
                activeTab === 'timeline'
                  ? 'bg-white text-blue-600 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Calendar className="w-3.5 h-3.5" />
              Časová osa (Timeline)
            </button>
          </div>

          {/* Quick Metrics */}
          <div className="flex items-center gap-4 text-xs text-slate-500">
            <div className="flex items-center gap-1.5">
              <CheckCircle className="w-4 h-4 text-emerald-500" />
              <span>Dokončeno: <strong className="text-slate-800">{doneTasks}/{totalTasks}</strong></span>
            </div>
            <div className="w-32 bg-slate-200 rounded-full h-2 overflow-hidden">
              <div
                className="bg-emerald-500 h-2 rounded-full transition-all duration-300"
                style={{ width: `${progressPercent}%` }}
              />
            </div>
            <span className="font-semibold text-slate-700">{progressPercent}%</span>
          </div>
        </div>
      </div>

      {/* Main View Area */}
      <div className="flex-1">
        {activeTab === 'kanban' ? (
          <KanbanBoard
            project={project}
            tasks={tasks}
            sections={sections}
            onOpenTask={(task) => setSelectedTask(task)}
          />
        ) : (
          <Timeline
            tasks={tasks}
            sections={sections}
            onOpenTask={(task) => setSelectedTask(task)}
          />
        )}
      </div>

      {/* Modals */}
      {selectedTask && (
        <TaskModal
          task={selectedTask}
          project={project}
          sections={sections}
          onClose={() => setSelectedTask(null)}
        />
      )}

      {showSectionManager && (
        <SectionManager
          projectId={project.id}
          sections={sections}
          onClose={() => setShowSectionManager(false)}
        />
      )}

      {showMemberManager && (
        <MemberManager
          project={project}
          onClose={() => setShowMemberManager(false)}
        />
      )}
    </div>
  );
};
