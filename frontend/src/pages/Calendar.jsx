import { useTranslation } from "react-i18next";
import { useState, useRef, useEffect, useCallback, useMemo } from 'react';
import {
  CalendarDays,
  CloudRain,
  Droplets,
  Leaf,
  Activity,
  CheckCircle,
  Zap,
  Plus,
  Trash2,
  MapPin,
  X,
  Wind,
  Thermometer,
  Clock,
  Edit3,
  RotateCcw,
  Sprout,
  Repeat,
  AlertCircle,
} from 'lucide-react';
import api from '../services/api';
import { toast } from 'react-toastify';
import { motion } from 'framer-motion';
import { toSpeechLocale } from '../utils/languageUtils';

const EMPTY_TASK_FORM = {
  farm_id: '',
  crop_id: '',
  task_type: 'Water',
  title: '',
  description: '',
  scheduled_date: new Date().toISOString().slice(0, 10),
  priority: 'normal',
  recurrence: 'none',
};

const Calendar = ({ farmIdFilter = '', embedded = false, viewMode = 'calendar' }) => {
  const { t, i18n } = useTranslation();
  const locale = toSpeechLocale(i18n?.language || 'en');

  const [tasks, setTasks] = useState([]);
  const [taskStatusFilter, setTaskStatusFilter] = useState(viewMode === 'tasks' ? 'pending' : 'all');
  const [taskTypeFilter, setTaskTypeFilter] = useState('ALL');
  const [farms, setFarms] = useState([]);
  const [crops, setCrops] = useState([]);
  const [plotWeather, setPlotWeather] = useState(null);
  const [selectedFarmId, setSelectedFarmId] = useState(farmIdFilter || '');
  const [loading, setLoading] = useState(true);
  const [predicting, setPredicting] = useState(false);

  // Add / Edit Task Modal
  const [showTaskModal, setShowTaskModal] = useState(false);
  const [editingTaskId, setEditingTaskId] = useState(null);
  const taskCreateKey = useRef(null);
  const taskSubmitLock = useRef(false);
  const [taskForm, setTaskForm] = useState({ ...EMPTY_TASK_FORM, farm_id: farmIdFilter || '' });

  useEffect(() => {
    setSelectedFarmId(farmIdFilter || '');
  }, [farmIdFilter]);

  useEffect(() => {
    setTaskStatusFilter(viewMode === 'tasks' ? 'pending' : 'all');
  }, [viewMode]);

  const fetchTasks = useCallback(async () => {
    try {
      const params = {
        include_completed: true,
        ...(selectedFarmId ? { farm_id: selectedFarmId } : {}),
      };
      const weatherUrl = selectedFarmId ? `/weather?farm_id=${encodeURIComponent(selectedFarmId)}` : '/weather';
      const [tasksRes, farmsRes, cropsRes, weatherRes] = await Promise.all([
        api.get('/calendar/tasks', { params }),
        api.get('/farms').catch(() => ({ data: [] })),
        api.get('/crops').catch(() => ({ data: [] })),
        api.get(weatherUrl).catch(() => ({ data: null })),
      ]);
      setTasks(Array.isArray(tasksRes.data) ? tasksRes.data : []);
      if (Array.isArray(farmsRes.data)) setFarms(farmsRes.data);
      if (Array.isArray(cropsRes.data)) setCrops(cropsRes.data);
      if (weatherRes?.data && typeof weatherRes.data.temperature === 'number') {
        setPlotWeather(weatherRes.data);
      } else {
        setPlotWeather(null);
      }
    } catch {
      toast.error('Failed to load tasks');
    } finally {
      setLoading(false);
    }
  }, [selectedFarmId]);

  useEffect(() => {
    fetchTasks();
  }, [fetchTasks]);

  const handlePredict = async () => {
    setPredicting(true);
    try {
      const url = selectedFarmId ? `/calendar/predict?farm_id=${encodeURIComponent(selectedFarmId)}` : '/calendar/predict';
      const res = await api.post(url);
      if (res.data.tasks_shifted > 0) {
        toast.success(`AI adjusted ${res.data.tasks_shifted} tasks based on plot weather forecast!`);
      } else {
        toast.info(res.data.message);
      }
      fetchTasks();
    } catch {
      toast.error('AI Prediction failed');
    } finally {
      setPredicting(false);
    }
  };

  const handleComplete = async (taskId) => {
    try {
      const res = await api.put(`/calendar/tasks/${taskId}/complete`);
      if (res?.data?.next_task_id) {
        toast.success('Task completed & next recurring cycle scheduled!');
        fetchTasks();
      } else {
        toast.success('Task marked complete for this plot!');
        setTasks((prev) =>
          prev.map((tk) =>
            tk.id === taskId ? { ...tk, is_completed: true, completed_at: new Date().toISOString() } : tk
          )
        );
      }
    } catch {
      toast.error('Failed to complete task');
    }
  };

  const handleReopenTask = async (taskId) => {
    try {
      const res = await api.put(`/calendar/tasks/${taskId}`, { is_completed: false });
      setTasks((prev) =>
        prev.map((tk) => (tk.id === taskId ? { ...tk, ...(res?.data || {}), is_completed: false, completed_at: null } : tk))
      );
      toast.info('Task reopened');
    } catch {
      toast.error('Could not reopen task');
    }
  };

  const handleSnoozeDay = async (task) => {
    const base = task.scheduled_date ? new Date(task.scheduled_date) : new Date();
    base.setDate(base.getDate() + 1);
    const nextIso = base.toISOString();
    try {
      const res = await api.put(`/calendar/tasks/${task.id}`, { scheduled_date: nextIso });
      setTasks((prev) =>
        prev.map((tk) =>
          tk.id === task.id
            ? { ...tk, ...(res?.data || {}), scheduled_date: nextIso, ai_adjusted: false, reason: null }
            : tk
        )
      );
      toast.info('Rescheduled by +1 day');
    } catch {
      toast.error('Could not reschedule task');
    }
  };

  const handleDeleteTask = async (taskId) => {
    try {
      await api.delete(`/calendar/tasks/${taskId}`);
      setTasks((prev) => prev.filter((tk) => tk.id !== taskId));
      toast.info('Task deleted');
    } catch {
      toast.error('Could not delete task');
    }
  };

  const openCreateModal = () => {
    taskCreateKey.current = crypto.randomUUID();
    setEditingTaskId(null);
    setTaskForm({
      ...EMPTY_TASK_FORM,
      farm_id: selectedFarmId || '',
      scheduled_date: new Date().toISOString().slice(0, 10),
    });
    setShowTaskModal(true);
  };

  const openEditModal = (task) => {
    setEditingTaskId(task.id);
    setTaskForm({
      farm_id: task.farm_id || '',
      crop_id: task.crop_id || '',
      task_type: task.task_type || 'Water',
      title: task.title || '',
      description: task.description || '',
      scheduled_date: task.scheduled_date ? new Date(task.scheduled_date).toISOString().slice(0, 10) : new Date().toISOString().slice(0, 10),
      priority: task.priority || 'normal',
      recurrence: task.recurrence || 'none',
    });
    setShowTaskModal(true);
  };

  const handleTaskModalSubmit = async (e) => {
    e.preventDefault();
    if (!taskForm.title.trim() || taskSubmitLock.current) return;
    const chosenCrop = crops.find((c) => c.id === taskForm.crop_id);
    const farmIdToUse = taskForm.farm_id || chosenCrop?.farm_id || selectedFarmId || farms[0]?.id || 'default-farm';
    const payload = {
      crop_id: taskForm.crop_id || chosenCrop?.id || 'general',
      farm_id: farmIdToUse,
      task_type: taskForm.task_type,
      title: taskForm.title.trim(),
      description: taskForm.description.trim() || null,
      scheduled_date: new Date(`${taskForm.scheduled_date}T08:00:00`).toISOString(),
      priority: taskForm.priority,
      recurrence: taskForm.recurrence,
    };

    taskSubmitLock.current = true;
    try {
      if (editingTaskId) {
        await api.put(`/calendar/tasks/${editingTaskId}`, payload);
        toast.success('Task updated!');
      } else {
        await api.post('/calendar/tasks', { ...payload, idempotency_key: taskCreateKey.current ||= crypto.randomUUID() });
        toast.success('Plot task scheduled!');
      }
      setShowTaskModal(false);
      setEditingTaskId(null);
      setTaskForm({ ...EMPTY_TASK_FORM, farm_id: selectedFarmId || '' });
      fetchTasks();
    } catch {
      toast.error(editingTaskId ? 'Failed to update task' : 'Failed to schedule task. Check existing tasks before retrying.');
    } finally {
      taskSubmitLock.current = false;
    }
  };

  const getFarmLabel = (fid) => farms.find((f) => f.id === fid)?.name || 'Plot';

  const getTaskIcon = (type) => {
    switch (type) {
      case 'Water':
        return <Droplets className="text-blue-500" />;
      case 'Fertilize':
        return <Leaf className="text-[#096B50]" />;
      case 'Spray':
        return <Wind className="text-purple-500" />;
      case 'Weed':
        return <Sprout className="text-lime-600" />;
      case 'Harvest':
        return <Activity className="text-amber-500" />;
      default:
        return <CheckCircle className="text-gray-500" />;
    }
  };

  const getTaskTypeLabel = (type) => {
    switch (type) {
      case 'Water':
        return t('task_type_water', 'Irrigation');
      case 'Fertilize':
        return t('task_type_fertilize', 'Fertilizer');
      case 'Spray':
        return t('task_type_spray', 'Spray');
      case 'Weed':
        return t('task_type_weed', 'Weeding');
      case 'Harvest':
        return t('task_type_harvest', 'Harvest');
      default:
        return t('task_type_inspection', 'Crop Inspection');
    }
  };

  const { overdueCount, dueTodayCount, upcomingCount, completedCount, todayStart, todayEnd } = useMemo(() => {
    const start = new Date();
    start.setHours(0, 0, 0, 0);
    const end = new Date(start);
    end.setDate(end.getDate() + 1);

    let overdue = 0;
    let today = 0;
    let upcoming = 0;
    let done = 0;

    for (const tk of tasks) {
      if (tk.is_completed) {
        done++;
        continue;
      }
      const d = tk.scheduled_date ? new Date(tk.scheduled_date) : null;
      if (d && d < start) overdue++;
      else if (d && d >= start && d < end) today++;
      else upcoming++;
    }

    return { overdueCount: overdue, dueTodayCount: today, upcomingCount: upcoming, completedCount: done, todayStart: start, todayEnd: end };
  }, [tasks]);

  const visibleTasks = useMemo(() => {
    return tasks.filter((tk) => {
      if (taskTypeFilter !== 'ALL' && tk.task_type !== taskTypeFilter) return false;
      if (taskStatusFilter === 'completed') return Boolean(tk.is_completed);
      if (taskStatusFilter === 'pending') return !tk.is_completed;
      if (taskStatusFilter === 'overdue') {
        const d = tk.scheduled_date ? new Date(tk.scheduled_date) : null;
        return !tk.is_completed && Boolean(d && d < todayStart);
      }
      if (taskStatusFilter === 'today') {
        const d = tk.scheduled_date ? new Date(tk.scheduled_date) : null;
        return !tk.is_completed && Boolean(d && d >= todayStart && d < todayEnd);
      }
      return true;
    });
  }, [tasks, taskStatusFilter, taskTypeFilter, todayStart, todayEnd]);

  if (loading) {
    return (
      <div className="flex justify-center items-center h-[60vh]">
        <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-[#096B50]"></div>
      </div>
    );
  }

  const HeadingTag = embedded ? 'h2' : 'h1';

  return (
    <div className={embedded ? 'w-full min-w-0 space-y-4 overflow-hidden' : 'max-w-6xl mx-auto w-full min-w-0 space-y-4 overflow-hidden'}>
      {/* Header */}
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
        <div>
          <HeadingTag className="text-xl sm:text-2xl font-bold text-gray-900 dark:text-white flex items-center gap-2 sm:gap-3">
            <CalendarDays className="w-6 h-6 sm:w-7 sm:h-7 text-[#096B50] dark:text-[#D3F881] shrink-0" />
            {viewMode === 'tasks' ? t('daily_tasks', 'Daily Farm Tasks') : t('ai_crop_calendar')}
          </HeadingTag>
          <p className="text-sm sm:text-base text-gray-500 dark:text-gray-400 mt-1 font-medium">
            {viewMode === 'tasks'
              ? 'Complete scheduled watering, spraying, fertilization, and field checks per plot.'
              : `${t("predictive_timeline_")} Tasks stay strictly isolated per farm plot & crop.`}
          </p>
        </div>
        <div className="flex flex-wrap gap-2 w-full sm:w-auto shrink-0">
          <button
            type="button"
            onClick={openCreateModal}
            className="flex-1 sm:flex-none justify-center min-h-[44px] whitespace-nowrap bg-white dark:bg-[#13261F] border border-gray-200 dark:border-[#1E3B2F] text-gray-800 dark:text-white px-4 py-2.5 rounded-xl font-bold flex items-center gap-1.5 hover:border-[#096B50] transition text-sm cursor-pointer"
          >
            <Plus size={16} /> {t('add_task_btn', 'Add Task')}
          </button>
          <button
            type="button"
            onClick={handlePredict}
            disabled={predicting}
            className="flex-1 sm:flex-none justify-center min-h-[44px] whitespace-nowrap bg-[#096B50] text-white px-5 py-2.5 rounded-xl font-bold flex items-center gap-2 hover:bg-[#103D32] transition shadow-md disabled:opacity-70 text-sm cursor-pointer"
          >
            <Zap size={16} className={predicting ? "animate-pulse" : ""} />
            {predicting ? t('scheduling_btn', 'Scheduling...') : t('ai_weather_shift_btn', 'AI Schedule & Weather Shift')}
          </button>
        </div>
      </div>

      {/* Live Plot Weather Readiness Strip */}
      {plotWeather && (
        <div className="bg-[#096B50]/10 dark:bg-[#13261F] border border-[#096B50]/20 dark:border-[#1E3B2F] rounded-2xl p-3.5 sm:px-5 flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="flex items-center flex-wrap gap-4 font-semibold text-gray-800 dark:text-gray-100">
            <span className="inline-flex items-center gap-1.5 text-[#096B50] dark:text-[#D3F881] font-bold">
              <MapPin size={14} /> {plotWeather.location_name}
            </span>
            <span className="inline-flex items-center gap-1">
              <Thermometer size={14} className="text-orange-500" /> {Math.round(plotWeather.temperature)}°C
            </span>
            <span className="inline-flex items-center gap-1">
              <CloudRain size={14} className="text-blue-500" /> {Math.round(plotWeather.rain_probability || 0)}% rain ({plotWeather.weather_condition})
            </span>
            <span className="inline-flex items-center gap-1">
              <Wind size={14} className="text-teal-500" /> {plotWeather.wind_speed} m/s
            </span>
          </div>
          <span className={`px-2.5 py-1 rounded-full font-bold ${
            (plotWeather.rain_probability || 0) >= 45 || (plotWeather.wind_speed || 0) > 4.2
              ? 'bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-200'
              : 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-200'
          }`}>
            {(plotWeather.rain_probability || 0) >= 45
              ? t('adv_spray_rain', 'Rain forecast — delay spraying & irrigation')
              : (plotWeather.wind_speed || 0) > 4.2
                ? t('adv_spray_wind', 'Windy — delay chemical spray')
                : t('adv_spray_clear', 'Good conditions for field work')}
          </span>
        </div>
      )}

      {/* Daily Task KPI Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        {[
          { id: 'overdue', label: t('overdue_tasks', 'Overdue'), count: overdueCount, cls: 'text-rose-600 dark:text-rose-400 bg-rose-50 dark:bg-rose-950/20 border-rose-200/70 dark:border-rose-900/40' },
          { id: 'today', label: t('due_today', 'Due Today'), count: dueTodayCount, cls: 'text-amber-700 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/20 border-amber-200/70 dark:border-amber-900/40' },
          { id: 'pending', label: t('pending_filter', 'Pending'), count: upcomingCount, cls: 'text-[#096B50] dark:text-[#D3F881] bg-[#F7F9F4] dark:bg-[#13261F] border-gray-200/80 dark:border-[#1E3B2F]' },
          { id: 'completed', label: t('done_filter', 'Completed'), count: completedCount, cls: 'text-emerald-700 dark:text-emerald-300 bg-emerald-50/70 dark:bg-emerald-950/20 border-emerald-200/70 dark:border-emerald-900/40' },
        ].map((card) => (
          <button
            key={card.id}
            type="button"
            onClick={() => setTaskStatusFilter(card.id)}
            className={`p-3.5 rounded-2xl border text-left transition cursor-pointer ${card.cls} ${
              taskStatusFilter === card.id ? 'ring-2 ring-[#096B50]' : ''
            }`}
          >
            <div className="text-xs font-bold uppercase tracking-wider opacity-85">{card.label}</div>
            <div className="text-2xl font-black mt-0.5">{card.count}</div>
          </button>
        ))}
      </div>

      {/* Plot Filter Strip */}
      {farms.length > 0 && (
        <div className="flex items-center gap-2 overflow-x-auto pb-1">
          <button
            type="button"
            onClick={() => setSelectedFarmId('')}
            className={`px-3.5 py-1.5 rounded-full text-xs font-bold whitespace-nowrap border transition cursor-pointer ${
              !selectedFarmId ? 'bg-[#096B50] text-white border-[#096B50]' : 'bg-white dark:bg-[#13261F] text-gray-600 dark:text-gray-300 border-gray-200 dark:border-[#1E3B2F]'
            }`}
          >
            {t('all_farm_plots', 'All Farm Plots')}
          </button>
          {farms.map((f) => (
            <button
              key={f.id}
              type="button"
              onClick={() => setSelectedFarmId(f.id)}
              className={`px-3.5 py-1.5 rounded-full text-xs font-bold whitespace-nowrap border transition cursor-pointer ${
                selectedFarmId === f.id ? 'bg-[#096B50] text-white border-[#096B50]' : 'bg-white dark:bg-[#13261F] text-gray-600 dark:text-gray-300 border-gray-200 dark:border-[#1E3B2F]'
              }`}
            >
              {f.name}
            </button>
          ))}
        </div>
      )}

      {/* Tasks Card */}
      <div className="bg-white dark:bg-[#13261F] rounded-2xl sm:rounded-3xl border border-gray-200 dark:border-[#1E3B2F] shadow-sm overflow-hidden">
        <div className="p-4 sm:p-6 border-b border-gray-100 dark:border-[#1E3B2F] bg-[#F7F9F4] dark:bg-[#0D1A15] flex flex-wrap justify-between items-center gap-3">
          <h2 className="text-lg sm:text-xl font-bold text-gray-900 dark:text-white flex items-center gap-2">
            {viewMode === 'tasks' ? t('daily_tasks', 'Daily Tasks') : t('upcoming_tasks')} ({visibleTasks.length})
          </h2>
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={taskTypeFilter}
              onChange={(e) => setTaskTypeFilter(e.target.value)}
              aria-label="Filter by task type"
              className="px-3 py-1.5 rounded-xl text-xs font-bold bg-white dark:bg-gray-800 text-gray-700 dark:text-gray-200 border border-gray-200 dark:border-gray-700 outline-none"
            >
              <option value="ALL">{t('all_filter', 'All')} Types</option>
              <option value="Water">{t('task_type_water', 'Irrigation')}</option>
              <option value="Fertilize">{t('task_type_fertilize', 'Fertilizer')}</option>
              <option value="Spray">{t('task_type_spray', 'Spray')}</option>
              <option value="Weed">{t('task_type_weed', 'Weeding')}</option>
              <option value="Inspection">{t('task_type_inspection', 'Crop Inspection')}</option>
              <option value="Harvest">{t('task_type_harvest', 'Harvest')}</option>
            </select>

            <div className="flex flex-wrap items-center gap-1.5 text-xs font-bold">
              {[
                { id: 'all', label: t('all_filter', 'All') },
                { id: 'pending', label: t('pending_filter', 'Pending') },
                { id: 'today', label: t('due_today', 'Due Today') },
                { id: 'overdue', label: t('overdue_tasks', 'Overdue') },
                { id: 'completed', label: t('done_filter', 'Done') },
              ].map((st) => (
                <button
                  key={st.id}
                  type="button"
                  onClick={() => setTaskStatusFilter(st.id)}
                  className={`px-3 py-2 min-h-[38px] rounded-xl transition cursor-pointer ${
                    taskStatusFilter === st.id
                      ? 'bg-[#096B50] text-white'
                      : 'bg-white dark:bg-gray-800 text-gray-600 dark:text-gray-300 border border-gray-200 dark:border-gray-700'
                  }`}
                >
                  {st.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        {visibleTasks.length === 0 ? (
          <div className="text-center py-16 px-4">
            <CalendarDays className="w-14 h-14 text-gray-300 mx-auto mb-3" />
            <h3 className="text-lg font-bold text-gray-600 dark:text-gray-300 mb-1">
              {taskStatusFilter === 'pending' && tasks.length > 0 ? 'All Tasks Completed!' : t("no_tasks_scheduled")}
            </h3>
            <p className="text-sm text-gray-400">Run AI Schedule or add a plot-specific irrigation/spray reminder.</p>
          </div>
        ) : (
          <div className="divide-y divide-gray-100 dark:divide-[#1E3B2F]">
            {visibleTasks.map((task) => {
              const schedDate = task.scheduled_date ? new Date(task.scheduled_date) : null;
              const isOverdue = !task.is_completed && schedDate && schedDate < todayStart;
              const isDueToday = !task.is_completed && schedDate && schedDate >= todayStart && schedDate < todayEnd;

              return (
                <motion.div
                  initial={{ opacity: 0, y: 10 }}
                  animate={{ opacity: 1, y: 0 }}
                  key={task.id}
                  className={`p-4 sm:p-5 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 hover:bg-gray-50/70 dark:hover:bg-[#0D1A15]/60 transition ${
                    task.is_completed ? 'opacity-70' : ''
                  }`}
                >
                  <div className="flex items-start sm:items-center gap-3 sm:gap-5 min-w-0">
                    <div className="flex flex-col items-center justify-center min-w-[52px]">
                      <span className="text-xs font-bold text-gray-500 uppercase">
                        {schedDate ? schedDate.toLocaleString(locale, { month: 'short' }) : '--'}
                      </span>
                      <span className="text-2xl font-black text-gray-900 dark:text-white">
                        {schedDate ? schedDate.getDate() : '--'}
                      </span>
                    </div>

                    <div className={`p-3 rounded-2xl shrink-0 ${
                      task.task_type === 'Water'
                        ? 'bg-blue-50 dark:bg-blue-950/30'
                        : task.task_type === 'Fertilize'
                          ? 'bg-green-50 dark:bg-emerald-950/30'
                          : task.task_type === 'Spray'
                            ? 'bg-purple-50 dark:bg-purple-950/30'
                            : 'bg-amber-50 dark:bg-amber-950/30'
                    }`}>
                      {getTaskIcon(task.task_type)}
                    </div>

                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className={`text-base sm:text-lg font-bold text-gray-900 dark:text-white ${task.is_completed ? 'line-through' : ''}`}>
                          {task.title}
                        </h3>
                        {task.priority === 'high' && !task.is_completed && (
                          <span className="inline-flex items-center gap-1 text-xs font-bold px-2 py-0.5 rounded-full bg-rose-100 text-rose-700 dark:bg-rose-900/40 dark:text-rose-200">
                            <AlertCircle size={10} /> {t('high_priority', 'High Priority')}
                          </span>
                        )}
                        {isOverdue && (
                          <span className="text-xs font-bold px-2 py-0.5 rounded-full bg-rose-100 text-rose-700 dark:bg-rose-900/40 dark:text-rose-200">
                            {t('overdue_tasks', 'Overdue')}
                          </span>
                        )}
                        {isDueToday && (
                          <span className="text-xs font-bold px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-200">
                            {t('due_today', 'Due Today')}
                          </span>
                        )}
                        {task.farm_id && (
                          <span className="inline-flex items-center gap-1 text-xs font-bold px-2 py-0.5 rounded-full bg-[#096B50]/10 text-[#096B50] dark:text-[#D3F881]">
                            <MapPin size={10} /> {task.plot_name || getFarmLabel(task.farm_id)}
                          </span>
                        )}
                        {task.recurrence && task.recurrence !== 'none' && (
                          <span className="inline-flex items-center gap-1 text-xs font-bold px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-200">
                            <Repeat size={10} /> {task.recurrence.replace(/_/g, ' ')}
                          </span>
                        )}
                        {task.ai_adjusted && (
                          <span className="bg-indigo-100 text-indigo-700 text-xs font-bold px-2 py-0.5 rounded-full flex items-center gap-1 shrink-0">
                            <CloudRain size={11} /> {t("ai_shifted")}
                          </span>
                        )}
                      </div>

                      {task.ai_adjusted && task.reason ? (
                        <p className="text-indigo-600 dark:text-indigo-300 font-medium text-xs sm:text-sm mt-1">↳ {task.reason}</p>
                      ) : (
                        <p className="text-gray-500 dark:text-gray-400 text-xs mt-1">
                          {getTaskTypeLabel(task.task_type)}{task.description ? ` • ${task.description}` : ''}
                        </p>
                      )}
                    </div>
                  </div>

                  <div className="self-end sm:self-center flex flex-wrap items-center gap-1.5 shrink-0">
                    {!task.is_completed ? (
                      <>
                        <button
                          type="button"
                          onClick={() => handleSnoozeDay(task)}
                          className="px-2.5 py-1.5 rounded-xl border border-gray-200 dark:border-[#1E3B2F] text-xs font-bold text-gray-600 dark:text-gray-300 hover:border-[#096B50] hover:text-[#096B50] flex items-center gap-1 transition cursor-pointer"
                          title="Reschedule +1 day"
                        >
                          <Clock size={12} /> {t('snooze_day', '+1 Day')}
                        </button>
                        <button
                          type="button"
                          onClick={() => openEditModal(task)}
                          aria-label={`Edit ${task.title}`}
                          className="p-2 text-gray-500 hover:text-[#096B50] rounded-xl hover:bg-emerald-50 dark:hover:bg-emerald-950/30 transition cursor-pointer"
                          title={t('edit_task', 'Edit')}
                        >
                          <Edit3 size={15} />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleComplete(task.id)}
                          aria-label={`Complete ${task.title}`}
                          className="px-3.5 py-2 rounded-xl bg-[#096B50] text-white text-xs font-bold hover:bg-[#103D32] flex items-center gap-1.5 transition cursor-pointer"
                        >
                          <CheckCircle size={15} /> {t('complete_btn', 'Complete')}
                        </button>
                      </>
                    ) : (
                      <>
                        <div className="text-[#096B50] dark:text-[#D3F881] flex items-center gap-1.5 font-bold text-xs px-3 py-1.5 rounded-xl bg-[#096B50]/10">
                          <CheckCircle size={15} /> {t("done")}
                        </div>
                        <button
                          type="button"
                          onClick={() => handleReopenTask(task.id)}
                          aria-label={`Undo ${task.title}`}
                          className="px-2.5 py-1.5 rounded-xl border border-gray-200 dark:border-[#1E3B2F] text-xs font-bold text-gray-600 dark:text-gray-300 hover:border-amber-500 flex items-center gap-1 transition cursor-pointer"
                        >
                          <RotateCcw size={12} /> {t('reopen_task', 'Undo')}
                        </button>
                      </>
                    )}
                    <button
                      type="button"
                      onClick={() => handleDeleteTask(task.id)}
                      aria-label={`Delete ${task.title}`}
                      className="p-2 text-gray-400 hover:text-red-500 rounded-xl hover:bg-red-50 transition cursor-pointer"
                    >
                      <Trash2 size={16} />
                    </button>
                  </div>
                </motion.div>
              );
            })}
          </div>
        )}
      </div>

      {/* Add / Edit Plot Task Modal */}
      {showTaskModal && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white dark:bg-[#13261F] rounded-3xl max-w-md w-full p-6 shadow-2xl border border-gray-200 dark:border-[#1E3B2F]">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-lg font-extrabold text-gray-900 dark:text-white">
                {editingTaskId ? t('edit_task', 'Edit Plot Task') : 'Schedule Plot Task'}
              </h3>
              <button type="button" onClick={() => setShowTaskModal(false)} className="p-1.5 text-gray-400 hover:text-gray-700 rounded-lg cursor-pointer">
                <X size={18} />
              </button>
            </div>
            <form onSubmit={handleTaskModalSubmit} className="space-y-3.5">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-gray-600 dark:text-gray-300 mb-1">Plot</label>
                  <select
                    value={taskForm.farm_id}
                    onChange={(e) => setTaskForm((p) => ({ ...p, farm_id: e.target.value }))}
                    className="w-full border border-gray-200 dark:border-[#1E3B2F] bg-[#F7F9F4] dark:bg-[#0D1A15] rounded-xl px-3 py-2 text-sm text-gray-900 dark:text-white"
                  >
                    <option value="">Select Plot...</option>
                    {farms.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-bold text-gray-600 dark:text-gray-300 mb-1">Crop (optional)</label>
                  <select
                    value={taskForm.crop_id}
                    onChange={(e) => {
                      const c = crops.find((cr) => cr.id === e.target.value);
                      setTaskForm((p) => ({ ...p, crop_id: e.target.value, farm_id: c?.farm_id || p.farm_id }));
                    }}
                    className="w-full border border-gray-200 dark:border-[#1E3B2F] bg-[#F7F9F4] dark:bg-[#0D1A15] rounded-xl px-3 py-2 text-sm text-gray-900 dark:text-white"
                  >
                    <option value="">Any Crop on Plot</option>
                    {crops.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.crop_name} ({getFarmLabel(c.farm_id)})
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-gray-600 dark:text-gray-300 mb-1">Type</label>
                  <select
                    value={taskForm.task_type}
                    onChange={(e) => setTaskForm((p) => ({ ...p, task_type: e.target.value }))}
                    className="w-full border border-gray-200 dark:border-[#1E3B2F] bg-[#F7F9F4] dark:bg-[#0D1A15] rounded-xl px-3 py-2 text-sm text-gray-900 dark:text-white"
                  >
                    <option value="Water">{t('task_type_water', 'Irrigation')}</option>
                    <option value="Fertilize">{t('task_type_fertilize', 'Fertilizer')}</option>
                    <option value="Spray">{t('task_type_spray', 'Spray')}</option>
                    <option value="Weed">{t('task_type_weed', 'Weeding')}</option>
                    <option value="Inspection">{t('task_type_inspection', 'Crop Inspection')}</option>
                    <option value="Harvest">{t('task_type_harvest', 'Harvest')}</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-bold text-gray-600 dark:text-gray-300 mb-1">Date</label>
                  <input
                    type="date"
                    required
                    value={taskForm.scheduled_date}
                    onChange={(e) => setTaskForm((p) => ({ ...p, scheduled_date: e.target.value }))}
                    className="w-full border border-gray-200 dark:border-[#1E3B2F] bg-[#F7F9F4] dark:bg-[#0D1A15] rounded-xl px-3 py-2 text-sm text-gray-900 dark:text-white"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-gray-600 dark:text-gray-300 mb-1">Priority</label>
                  <select
                    value={taskForm.priority}
                    onChange={(e) => setTaskForm((p) => ({ ...p, priority: e.target.value }))}
                    className="w-full border border-gray-200 dark:border-[#1E3B2F] bg-[#F7F9F4] dark:bg-[#0D1A15] rounded-xl px-3 py-2 text-sm text-gray-900 dark:text-white"
                  >
                    <option value="normal">Normal</option>
                    <option value="high">{t('high_priority', 'High Priority')}</option>
                    <option value="low">Low</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-bold text-gray-600 dark:text-gray-300 mb-1">{t('recurring_label', 'Repeats')}</label>
                  <select
                    value={taskForm.recurrence}
                    onChange={(e) => setTaskForm((p) => ({ ...p, recurrence: e.target.value }))}
                    className="w-full border border-gray-200 dark:border-[#1E3B2F] bg-[#F7F9F4] dark:bg-[#0D1A15] rounded-xl px-3 py-2 text-sm text-gray-900 dark:text-white"
                  >
                    <option value="none">One-time</option>
                    <option value="daily">Daily</option>
                    <option value="every_3_days">Every 3 days</option>
                    <option value="weekly">Weekly</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-gray-600 dark:text-gray-300 mb-1">Task Title</label>
                <input
                  type="text"
                  required
                  placeholder="e.g. Top-dress NPK 19:19:19 on Plot B"
                  value={taskForm.title}
                  onChange={(e) => setTaskForm((p) => ({ ...p, title: e.target.value }))}
                  className="w-full border border-gray-200 dark:border-[#1E3B2F] bg-[#F7F9F4] dark:bg-[#0D1A15] rounded-xl px-3 py-2 text-sm text-gray-900 dark:text-white"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-gray-600 dark:text-gray-300 mb-1">Field Notes (optional)</label>
                <textarea
                  rows={2}
                  placeholder="Dosage, tank volume, or field observation..."
                  value={taskForm.description}
                  onChange={(e) => setTaskForm((p) => ({ ...p, description: e.target.value }))}
                  className="w-full border border-gray-200 dark:border-[#1E3B2F] bg-[#F7F9F4] dark:bg-[#0D1A15] rounded-xl px-3 py-2 text-sm text-gray-900 dark:text-white"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={() => setShowTaskModal(false)} className="px-4 py-2 rounded-xl border border-gray-200 dark:border-[#1E3B2F] text-xs font-bold text-gray-600 dark:text-gray-300 cursor-pointer">
                  Cancel
                </button>
                <button type="submit" className="px-4 py-2 rounded-xl bg-[#096B50] text-white text-xs font-bold hover:bg-[#103D32] cursor-pointer">
                  {editingTaskId ? 'Save Changes' : 'Schedule Task'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};

export default Calendar;
