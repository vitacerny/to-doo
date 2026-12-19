import React, { useState } from 'react';
import { Project, Task } from '../types';
import { useAuth } from '../context/AuthContext';
import { Calendar, CheckSquare, AlertCircle, Hand, Undo2, Users } from 'lucide-react';
import { canClaim, claimTask, releaseTask, taskAssignees } from '../services/taskAssignService';
import { Draggable } from '@hello-pangea/dnd';

interface TaskCardProps {
  task: Task;
  index: number;
  onClick: () => void;
  sectionName?: string;
  project: Project;
}

export const TaskCard: React.FC<TaskCardProps> = ({ task, index, onClick, sectionName, project }) => {
  const { usersList, userProfile } = useAuth();
  const assigneeIds = taskAssignees(task);
  const assignees = assigneeIds.map(id => usersList.find(u => u.uid === id)).filter((u): u is NonNullable<typeof u> => !!u);
  const me = userProfile?.uid || '';
  const mine = !!me && assigneeIds.includes(me);
  const [busy, setBusy] = useState(false);

  // „Vezmu si to“ / „Vrátit“ přímo na kartičce (klik neotevře detail)
  const runClaim = async (e: React.MouseEvent, release: boolean) => {
    e.stopPropagation();
    if (!userProfile || busy) return;
    if (release && !window.confirm('Opravdu úkol vrátit? Bude zase volný pro ostatní.')) return;
    setBusy(true);
    try {
      await (release ? releaseTask : claimTask)(task, userProfile, project, usersList);
    } catch (err) {
      alert((release ? 'Vrácení' : 'Převzetí') + ' úkolu se nepodařilo: ' + (err instanceof Error ? err.message : String(err)));
    } finally {
      setBusy(false);
    }
  };

  // Determine deadline status
  const isOverdue = task.deadline && task.status !== 'done' && new Date(task.deadline) < new Date(new Date().toDateString());
  const isNear = task.deadline && task.status !== 'done' && !isOverdue && (
    (new Date(task.deadline).getTime() - new Date().getTime()) / (1000 * 3600 * 24) <= 3
  );

  const priorityColors = {
    low: 'bg-slate-100 text-slate-600 border-slate-200',
    medium: 'bg-amber-50 text-amber-700 border-amber-200',
    high: 'bg-rose-50 text-rose-700 border-rose-200'
  };

  const priorityLabels = {
    low: 'Nízká',
    medium: 'Střední',
    high: 'Vysoká'
  };

  const completedSubtasks = task.subtasks?.filter(s => s.completed).length || 0;
  const totalSubtasks = task.subtasks?.length || 0;

  return (
    <Draggable draggableId={task.id} index={index}>
      {(provided, snapshot) => (
        <div
          ref={provided.innerRef}
          {...provided.draggableProps}
          {...provided.dragHandleProps}
          onClick={onClick}
          className={`bg-white p-4 rounded-xl border transition-all cursor-pointer select-none group ${
            snapshot.isDragging
              ? 'shadow-xl ring-2 ring-blue-500 rotate-1 border-blue-400'
              : 'shadow-sm hover:shadow-md border-slate-200/80 hover:border-slate-300'
          }`}
        >
          {/* Section badge & Priority */}
          <div className="flex items-center justify-between gap-2 mb-2">
            {sectionName ? (
              <span className="text-[11px] font-medium px-2 py-0.5 bg-slate-100 text-slate-600 rounded-md truncate max-w-[140px]">
                {sectionName}
              </span>
            ) : <span />}

            <span className={`text-[11px] font-semibold px-2 py-0.5 rounded-full border ${priorityColors[task.priority]}`}>
              {priorityLabels[task.priority]}
            </span>
          </div>

          {/* Title */}
          <h4 className="font-medium text-slate-800 text-sm leading-snug group-hover:text-blue-600 transition mb-2">
            {task.title}
          </h4>

          {/* Subtasks summary */}
          {totalSubtasks > 0 && (
            <div className="flex items-center gap-1.5 text-xs text-slate-500 mb-3 bg-slate-50 px-2 py-1 rounded">
              <CheckSquare className="w-3.5 h-3.5 text-slate-400" />
              <span>{completedSubtasks}/{totalSubtasks} podúkolů</span>
            </div>
          )}

          {/* Footer info: Deadline & Assignee */}
          <div className="flex items-center justify-between pt-2 border-t border-slate-100 mt-2 text-xs">
            {task.deadline ? (
              <div className={`flex items-center gap-1.5 font-medium ${
                isOverdue 
                  ? 'text-rose-600' 
                  : isNear 
                    ? 'text-amber-600' 
                    : 'text-slate-500'
              }`}>
                {isOverdue && <AlertCircle className="w-3.5 h-3.5 animate-pulse" />}
                <Calendar className="w-3.5 h-3.5" />
                <span>{new Date(task.deadline).toLocaleDateString('cs-CZ')}</span>
              </div>
            ) : (
              <div />
            )}

            {/* Řešitelé */}
            {assignees.length === 1 ? (
              <div
                title={`Dělá: ${assignees[0].displayName || assignees[0].email}`}
                className={`flex items-center gap-1.5 px-2 py-0.5 rounded-full font-medium text-[11px] ${mine ? 'bg-emerald-50 text-emerald-700' : 'bg-blue-50 text-blue-700'}`}
              >
                <div className={`w-4 h-4 rounded-full text-white flex items-center justify-center text-[9px] uppercase font-bold ${mine ? 'bg-emerald-600' : 'bg-blue-600'}`}>
                  {(assignees[0].displayName || assignees[0].email)[0]}
                </div>
                <span className="truncate max-w-[80px]">
                  {mine ? 'Já' : assignees[0].displayName?.split(' ')[0] || assignees[0].email.split('@')[0]}
                </span>
              </div>
            ) : assignees.length > 1 ? (
              <div
                title={'Dělají: ' + assignees.map(u => u.displayName || u.email).join(', ')}
                className="flex items-center -space-x-1"
              >
                {assignees.slice(0, 4).map(u => (
                  <div key={u.uid} className={`w-5 h-5 rounded-full border-2 border-white text-white flex items-center justify-center text-[9px] uppercase font-bold ${u.uid === me ? 'bg-emerald-600' : 'bg-blue-600'}`}>
                    {(u.displayName || u.email)[0]}
                  </div>
                ))}
                {assignees.length > 4 && <span className="pl-2 text-[11px] text-slate-500 font-semibold">+{assignees.length - 4}</span>}
              </div>
            ) : (
              <span className="text-[11px] font-semibold text-amber-700 bg-amber-50 border border-amber-200 px-2 py-0.5 rounded-full">Volné</span>
            )}
          </div>

          {/* Převzetí / vrácení úkolu */}
          {(canClaim(task, me) || (mine && task.status !== 'done')) && (
            <div className="flex items-center justify-between gap-2 mt-2">
              {task.multiAssign ? (
                <span className="flex items-center gap-1 text-[10px] text-slate-400"><Users className="w-3 h-3" /> může víc lidí</span>
              ) : <span />}
              {canClaim(task, me) ? (
                <button
                  onClick={e => runClaim(e, false)}
                  disabled={busy}
                  className="flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-bold disabled:opacity-50 cursor-pointer"
                >
                  <Hand className="w-3.5 h-3.5" /> Vezmu si to
                </button>
              ) : (
                <button
                  onClick={e => runClaim(e, true)}
                  disabled={busy}
                  className="flex items-center gap-1 px-2 py-1 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 text-[11px] font-semibold disabled:opacity-50 cursor-pointer"
                  title="Úkol nakonec neuděláš – bude zase volný"
                >
                  <Undo2 className="w-3.5 h-3.5" /> Vrátit
                </button>
              )}
            </div>
          )}
        </div>
      )}
    </Draggable>
  );
};
