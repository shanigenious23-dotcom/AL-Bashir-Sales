/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useMemo, useEffect } from 'react';
import {
  TrendingUp,
  User,
  Check,
  Trash2,
  Search,
  MessageSquare,
  AlertTriangle,
  Sliders,
  BarChart2,
  Award,
  BookOpen,
  Settings,
  HelpCircle,
  Plus,
  Edit,
  X,
  ClipboardList,
} from 'lucide-react';
import { deleteSurvey, addQuestion, updateQuestion, deleteQuestion, addAdvisor, deleteAdvisor } from './supabaseService';
import { Survey, Question, Advisor } from './types.js';

interface CRMDashboardProps {
  surveys: Survey[];
  questions: Question[];
  advisors: Advisor[];
  onSurveyDeleted: () => void;
  onQuestionsUpdated: () => void;
  onAdvisorsUpdated: () => void;
}

export default function CRMDashboard({
  surveys,
  questions = [],
  advisors = [],
  onSurveyDeleted,
  onQuestionsUpdated,
  onAdvisorsUpdated,
}: CRMDashboardProps) {
  const [activeTab, setActiveTab] = useState<'overview' | 'advisors' | 'parameters' | 'trends' | 'voc' | 'entries' | 'questions' | 'manage_advisors'>('overview');
  const [selectedAdvisor, setSelectedAdvisor] = useState('');

  // Used to animate bar charts growing in from 0 height on first paint
  // instead of just appearing at full height with no transition.
  const [chartsMounted, setChartsMounted] = useState(false);
  useEffect(() => {
    const t = requestAnimationFrame(() => setChartsMounted(true));
    return () => cancelAnimationFrame(t);
  }, []);

  // Sync default selected advisor
  useEffect(() => {
    if (advisors.length > 0) {
      if (!selectedAdvisor || !advisors.some(a => a.name === selectedAdvisor)) {
        setSelectedAdvisor(advisors[0].name);
      }
    }
  }, [advisors, selectedAdvisor]);
  
  // Search & Filter state for Admin / Entries log
  const [searchQuery, setSearchQuery] = useState('');
  const [filterSentiment, setFilterSentiment] = useState<'all' | 'promoters' | 'passives' | 'detractors'>('all');
  const [deletingId, setDeletingId] = useState<string | null>(null);

  // Dynamic questions and indicators state
  const [isAddingQuestion, setIsAddingQuestion] = useState(false);
  const [editingQuestion, setEditingQuestion] = useState<any | null>(null);
  const [questionHeader, setQuestionHeader] = useState('');
  const [questionLabel, setQuestionLabel] = useState('');
  const [questionDesc, setQuestionDesc] = useState('');
  const [questionError, setQuestionError] = useState('');
  const [questionSuccess, setQuestionSuccess] = useState('');

  // Dynamic advisors state
  const [isAddingAdvisor, setIsAddingAdvisor] = useState(false);
  const [newAdvisorName, setNewAdvisorName] = useState('');
  const [advisorError, setAdvisorError] = useState('');
  const [advisorSuccess, setAdvisorSuccess] = useState('');

  // Dynamic label dictionaries based on loaded questions catalog
  const PARAM_LABELS = useMemo(() => {
    const labels: { [key: string]: string } = {};
    questions.forEach(q => {
      labels[q.id] = q.label;
    });
    return labels;
  }, [questions]);

  const HEATMAP_PARAMS = useMemo(() => {
    return questions.map((q, idx) => ({
      key: q.id,
      header: q.header,
      label: q.label
    }));
  }, [questions]);

  // ────────────────────────────────────────────────────────
  // DYNAMIC CALCULATIONS
  // ────────────────────────────────────────────────────────

  // Compute average of a single survey
  const getSurveyAvg = (s: Survey) => {
    if (questions.length === 0) return 0;
    let sum = 0;
    let count = 0;
    questions.forEach(q => {
      if (s[q.id] !== undefined) {
        sum += s[q.id];
        count++;
      }
    });
    return count > 0 ? Number((sum / count).toFixed(2)) : 10;
  };

  // Process overall stats
  const stats = useMemo(() => {
    let total = surveys.length;
    if (total === 0) {
      return {
        overallAvg: 0,
        promotersCount: 0,
        passivesCount: 0,
        detractorsCount: 0,
        promotersPct: 0,
        passivesPct: 0,
        detractorsPct: 0,
        paramAverages: {},
        topAdvisor: 'None',
        lowestParam: 'None',
        monthlyStats: {},
        advisorStats: [],
        scoreDist: Array(11).fill(0),
        lowScoreCountByParam: {},
      };
    }

    let sumOverallAvg = 0;
    let promotersCount = 0;
    let passivesCount = 0;
    let detractorsCount = 0;

    const paramSums: { [key: string]: number } = {};
    const lowScoreCountByParam: { [key: string]: number } = {};

    questions.forEach(q => {
      paramSums[q.id] = 0;
      lowScoreCountByParam[q.id] = 0;
    });

    const scoreDist = Array(11).fill(0); // Index 0 is ignored, 1 to 10

    // Advisor mapping
    const advMap: { [key: string]: { sum: number; count: number; promoter: number; passive: number; detractor: number; params: { [key: string]: number } } } = {};
    const advisorsList = advisors.length > 0 ? advisors.map(a => a.name) : ['Iqtdar', 'Naeem', 'Bushra', 'Yasir', 'Moazzam'];
    advisorsList.forEach(name => {
      const initialParams: { [key: string]: number } = {};
      questions.forEach(q => {
        initialParams[q.id] = 0;
      });
      advMap[name] = {
        sum: 0,
        count: 0,
        promoter: 0,
        passive: 0,
        detractor: 0,
        params: initialParams,
      };
    });

    // Monthly mapping — spans from the earliest survey's month through the
    // current month, and keeps growing forward automatically each new month.
    // No fixed-size window, no hardcoded month names.
    const monthMap: { [key: string]: { sum: number; count: number; advisors: { [adv: string]: number } } } = {};
    const now = new Date();
    let earliestDate = now;
    if (surveys.length > 0) {
      const earliestTs = surveys.reduce((min, s) => {
        const t = new Date(s.timestamp).getTime();
        return t < min ? t : min;
      }, new Date(surveys[0].timestamp).getTime());
      earliestDate = new Date(earliestTs);
    }
    const cursorStart = new Date(earliestDate.getFullYear(), earliestDate.getMonth(), 1);
    const cursorEnd = new Date(now.getFullYear(), now.getMonth(), 1);
    for (let d = cursorStart; d <= cursorEnd; d = new Date(d.getFullYear(), d.getMonth() + 1, 1)) {
      const key = `${d.toLocaleString('en-US', { month: 'short' })}'${String(d.getFullYear()).slice(-2)}`;
      monthMap[key] = { sum: 0, count: 0, advisors: {} };
    }

    surveys.forEach(s => {
      const sAvg = getSurveyAvg(s);
      sumOverallAvg += sAvg;

      // Classify sentiment based on average
      if (sAvg >= 9.0) {
        promotersCount++;
      } else if (sAvg >= 7.0) {
        passivesCount++;
      } else {
        detractorsCount++;
      }

      // Rounded overall score for distribution (1 to 10)
      const roundedAvg = Math.max(1, Math.min(10, Math.round(sAvg)));
      scoreDist[roundedAvg]++;

      // Parameter sums & low scores (<7)
      questions.forEach(q => {
        const val = s[q.id] !== undefined ? Number(s[q.id]) : 10;
        paramSums[q.id] += val;
        if (val < 7) {
          lowScoreCountByParam[q.id] = (lowScoreCountByParam[q.id] || 0) + 1;
        }
      });

      // Advisor stats
      const advName = s.advisorName;
      if (advMap[advName] !== undefined) {
        advMap[advName].count++;
        advMap[advName].sum += sAvg;
        if (sAvg >= 9.0) advMap[advName].promoter++;
        else if (sAvg >= 7.0) advMap[advName].passive++;
        else advMap[advName].detractor++;

        questions.forEach(q => {
          const val = s[q.id] !== undefined ? Number(s[q.id]) : 10;
          advMap[advName].params[q.id] += val;
        });
      }

      // Map month — derived directly from the survey's own timestamp,
      // so it always lines up with whatever "now" actually is.
      const sDate = new Date(s.timestamp);
      const monthLabel = `${sDate.toLocaleString('en-US', { month: 'short' })}'${String(sDate.getFullYear()).slice(-2)}`;

      if (monthMap[monthLabel] !== undefined) {
        monthMap[monthLabel].count++;
        monthMap[monthLabel].sum += sAvg;
        if (!monthMap[monthLabel].advisors[advName]) {
          monthMap[monthLabel].advisors[advName] = 0;
        }
        monthMap[monthLabel].advisors[advName]++;
      }
    });

    const overallAvg = Number((sumOverallAvg / total).toFixed(2));
    const promotersPct = Number(((promotersCount / total) * 100).toFixed(1));
    const passivesPct = Number(((passivesCount / total) * 100).toFixed(1));
    const detractorsPct = Number(((detractorsCount / total) * 100).toFixed(1));

    const paramAverages: { [key: string]: number } = {};
    questions.forEach(q => {
      paramAverages[q.label] = total > 0 ? Number(((paramSums[q.id] || 0) / total).toFixed(2)) : 0;
    });

    // Find Lowest Parameter
    let lowestParam = questions[0]?.label || 'None';
    let minScore = 11;
    Object.entries(paramAverages).forEach(([p, val]) => {
      if (val < minScore) {
        minScore = val;
        lowestParam = p;
      }
    });

    // Advisor Ranking & Stats processing
    const processedAdvisors = Object.entries(advMap).map(([name, data]) => {
      const count = data.count;
      const avgScore = count ? Number((data.sum / count).toFixed(2)) : 0;
      const paramsAvg: { [key: string]: number } = {};
      Object.entries(data.params).forEach(([p, sum]) => {
        paramsAvg[p] = count ? Number((sum / count).toFixed(2)) : 0;
      });

      return {
        name,
        count,
        avg: avgScore,
        promoters: data.promoter,
        passives: data.passive,
        detractors: data.detractor,
        params: paramsAvg,
      };
    }).sort((a, b) => b.avg - a.avg);

    const topAdvisor = processedAdvisors[0]?.name || 'None';

    return {
      overallAvg,
      promotersCount,
      passivesCount,
      detractorsCount,
      promotersPct,
      passivesPct,
      detractorsPct,
      paramAverages,
      topAdvisor,
      lowestParam,
      monthlyStats: monthMap,
      advisorStats: processedAdvisors,
      scoreDist,
      lowScoreCountByParam,
    };
  }, [surveys, questions, advisors]);

  // Dynamic Complaint & Positive Themes from surveys
  const complaintThemes = useMemo(() => {
    if (surveys.length === 0) return [];
    
    // Count detractors (< 7) for each question
    const items = questions.map(q => {
      const count = surveys.filter(s => s[q.id] !== undefined && s[q.id] < 7).length;
      return {
        label: `${q.label} (low scores)`,
        count,
        color: count > 5 ? 'bg-red-500' : 'bg-amber-500'
      };
    }).filter(item => item.count > 0)
      .sort((a, b) => b.count - a.count);
      
    if (items.length === 0) return [];
    
    const maxCount = items[0].count;
    return items.map(item => ({
      ...item,
      pct: maxCount > 0 ? Math.round((item.count / maxCount) * 100) : 0
    }));
  }, [surveys, questions]);

  const positiveThemes = useMemo(() => {
    if (surveys.length === 0) return [];
    
    // Count promoters (>= 9) for each question
    const items = questions.map(q => {
      const count = surveys.filter(s => s[q.id] !== undefined && s[q.id] >= 9).length;
      return {
        label: `High satisfaction on: ${q.label}`,
        count: `${count} reviews`,
        rawCount: count
      };
    }).filter(item => item.rawCount > 0)
      .sort((a, b) => b.rawCount - a.rawCount);
      
    if (items.length === 0) return [];
    
    const maxCount = items[0].rawCount;
    return items.map(item => ({
      label: item.label,
      count: item.count,
      pct: maxCount > 0 ? Math.round((item.rawCount / maxCount) * 100) : 0
    }));
 }, [surveys, questions]);

  // Dynamic CRM Insights (worst / best performing parameters) from real stats
  const parameterInsights = useMemo(() => {
    if (surveys.length === 0 || questions.length === 0) return { worst: [] as any[], best: null as any };

    const ranked = questions.map(q => ({
      id: q.id,
      label: q.label,
      lowCount: stats.lowScoreCountByParam[q.id] || 0,
      avg: stats.paramAverages[q.label] ?? 10,
    }));

    const worst = [...ranked]
      .filter(p => p.lowCount > 0)
      .sort((a, b) => b.lowCount - a.lowCount)
      .slice(0, 2);

    const best = [...ranked].sort((a, b) => b.avg - a.avg)[0] || null;

    return { worst, best };
  }, [surveys, questions, stats]);

  // Dynamic monthly volume/score insight (replaces hardcoded "April anomaly" narrative)
  const monthlyInsight = useMemo(() => {
    const entries = Object.entries(stats.monthlyStats || {})
      .map(([month, data]: any) => ({
        month,
        count: data.count,
        avg: data.count > 0 ? Number((data.sum / data.count).toFixed(2)) : null,
      }))
      .filter(e => e.count > 0);

    if (entries.length < 2) return null;

    const peakVolume = [...entries].sort((a, b) => b.count - a.count)[0];
    const lowestScore = [...entries].sort((a, b) => (a.avg ?? 10) - (b.avg ?? 10))[0];
    const highestScore = [...entries].sort((a, b) => (b.avg ?? 0) - (a.avg ?? 0))[0];

    return { peakVolume, lowestScore, highestScore };
  }, [stats]);

  const handleDelete = async (id: string) => {
    setDeletingId(id);
    try {
      const success = await deleteSurvey(id);
      if (success) {
        onSurveyDeleted();
      }
    } catch (err) {
      console.error(err);
    } finally {
      setDeletingId(null);
    }
  };

  // Filters for Admin / Entries log
  const filteredSurveys = useMemo(() => {
    return surveys.filter(s => {
      // Search text matches customer, regNumber, remarks, or advisor
      const text = `${s.customerName} ${s.regNumber} ${s.advisorName} ${s.remarks}`.toLowerCase();
      const matchesSearch = text.includes(searchQuery.toLowerCase());

      // Sentiment filter
      const avg = getSurveyAvg(s);
      let matchesSentiment = true;
      if (filterSentiment === 'promoters') matchesSentiment = avg >= 9.0;
      else if (filterSentiment === 'passives') matchesSentiment = avg >= 7.0 && avg < 9.0;
      else if (filterSentiment === 'detractors') matchesSentiment = avg < 7.0;

      return matchesSearch && matchesSentiment;
    });
  }, [surveys, searchQuery, filterSentiment]);

  // Color mappings for scores (light-mode friendly)
  const scoreBadgeStyle = (score: number) => {
    if (score >= 9.5) return 'bg-green-50 text-green-700 border-green-200';
    if (score >= 9.0) return 'bg-emerald-50 text-emerald-700 border-emerald-100';
    if (score >= 7.0) return 'bg-amber-50 text-amber-700 border-amber-200';
    return 'bg-red-50 text-red-700 border-red-200';
  };

  const getHeatmapColor = (score: number) => {
    if (score >= 9.7) return { bg: 'bg-green-100/80', text: 'text-green-800 font-bold' };
    if (score >= 9.5) return { bg: 'bg-green-50/80', text: 'text-green-700 font-semibold' };
    if (score >= 9.3) return { bg: 'bg-yellow-50/80', text: 'text-yellow-800' };
    if (score >= 9.0) return { bg: 'bg-amber-50/80', text: 'text-amber-700' };
    return { bg: 'bg-red-100/80', text: 'text-red-800 font-bold' };
  };

  const handleQuestionSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setQuestionError('');
    setQuestionSuccess('');
    if (!questionHeader.trim() || !questionLabel.trim()) {
      setQuestionError('Short header and full label are required.');
      return;
    }

    try {
      if (isAddingQuestion) {
        await addQuestion({
          header: questionHeader,
          label: questionLabel,
          desc: questionDesc,
        });
        setQuestionSuccess('New survey question added successfully.');
        setIsAddingQuestion(false);
        setQuestionHeader('');
        setQuestionLabel('');
        setQuestionDesc('');
        onQuestionsUpdated();
      } else if (editingQuestion) {
        const updated = await updateQuestion(editingQuestion.id, {
          header: questionHeader,
          label: questionLabel,
          desc: questionDesc,
        });
        if (updated) {
          setQuestionSuccess('Survey question updated successfully.');
          setEditingQuestion(null);
          setQuestionHeader('');
          setQuestionLabel('');
          setQuestionDesc('');
          onQuestionsUpdated();
        } else {
          setQuestionError('Failed to update question.');
        }
      }
    } catch (err) {
      setQuestionError('Connection error to server.');
    }
  };

  const handleDeleteQuestion = async (id: string) => {
    if (!confirm('Are you sure you want to delete this question? This may impact statistical averages of past entries for this parameter.')) {
      return;
    }
    setQuestionError('');
    setQuestionSuccess('');
    try {
      const success = await deleteQuestion(id);
      if (success) {
        setQuestionSuccess('Question deleted successfully.');
        onQuestionsUpdated();
      } else {
        setQuestionError('Failed to delete question.');
      }
    } catch (err) {
      setQuestionError('Connection error to Supabase.');
    }
  };

  const handleAdvisorSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setAdvisorError('');
    setAdvisorSuccess('');
    if (!newAdvisorName.trim()) {
      setAdvisorError('Advisor name is required.');
      return;
    }

    try {
      await addAdvisor({ name: newAdvisorName.trim() });
      setAdvisorSuccess(`Advisor "${newAdvisorName.trim()}" added successfully.`);
      setNewAdvisorName('');
      setIsAddingAdvisor(false);
      onAdvisorsUpdated();
    } catch (err) {
      console.error(err);
      setAdvisorError('Connection error to Supabase.');
    }
  };

  const handleDeleteAdvisor = async (name: string) => {
    if (!confirm(`Are you sure you want to remove advisor "${name}"? Past survey records associated with this advisor will still be retained.`)) {
      return;
    }
    setAdvisorError('');
    setAdvisorSuccess('');
    try {
      const success = await deleteAdvisor(name);
      if (success) {
        setAdvisorSuccess(`Advisor "${name}" deleted successfully.`);
        onAdvisorsUpdated();
      } else {
        setAdvisorError('Failed to delete advisor.');
      }
    } catch (err) {
      console.error(err);
      setAdvisorError('Connection error to Supabase.');
    }
  };

  const activeAdvisorObj = stats.advisorStats.find((a: any) => a.name === selectedAdvisor) || stats.advisorStats[0];

  return (
    <div className="space-y-6 animate-fade-in" id="dashboard-wrapper">
      {/* Dynamic Nav Tabs - Frosted Glass styled */}
      <div className="flex border-b border-slate-200/60 overflow-x-auto glass-card rounded-xl p-1 shadow-md" id="dashboard-nav">
        {[
          { id: 'overview', label: 'Overview', icon: BarChart2 },
          { id: 'advisors', label: 'Performance', icon: Award },
          { id: 'parameters', label: 'Analysis', icon: Sliders },
          { id: 'trends', label: 'Trends', icon: TrendingUp },
          { id: 'voc', label: 'VOC & Issues', icon: MessageSquare },
          { id: 'entries', label: 'Admin / Entries log', icon: Settings },
          { id: 'questions', label: 'Survey Questions', icon: ClipboardList },
          { id: 'manage_advisors', label: 'Advisors', icon: User },
        ].map(tab => {
          const Icon = tab.icon;
          return (
            <button
              key={tab.id}
              onClick={() => setActiveTab(tab.id as any)}
              className={`flex items-center gap-2 px-5 py-3.5 text-xs font-semibold border-b-[3px] transition-all whitespace-nowrap cursor-pointer ${
                activeTab === tab.id
                  ? 'border-red-600 text-red-600 bg-red-50/50 font-bold'
                  : 'border-transparent text-slate-600 hover:text-slate-900 hover:bg-slate-100/50'
              }`}
            >
              <Icon className="w-4 h-4" />
              {tab.label}
            </button>
          );
        })}
      </div>

      {/* ── Tab: OVERVIEW ── */}
      {activeTab === 'overview' && (
        <div className="space-y-6 animate-fade-in" id="tab-overview">
          <div className="flex justify-between items-center glass-card p-5 rounded-xl shadow-sm border-slate-200/40">
            <div>
              <h2 className="font-display text-2xl text-slate-900 font-bold">TFM CRM Overview</h2>
              <p className="text-xs text-slate-500 mt-1">Real-time compilation of all in-house customer satisfaction parameters</p>
            </div>
            <div className="text-right">
              <span className="text-xs font-bold text-red-600 bg-red-50 px-3 py-1.5 border border-red-200 rounded-full uppercase tracking-wider">
                Live Server Synced
              </span>
            </div>
          </div>

          {/* KPI Grid */}
          <div className="grid grid-cols-2 md:grid-cols-4 lg:grid-cols-7 gap-4" id="kpi-grid">
            <div className="glass-card border-t-[4px] border-t-red-500 rounded-xl p-4 relative shadow-sm">
              <span className="text-[10px] font-bold text-slate-500 uppercase tracking-wider block">Overall Score</span>
              <span className="font-display text-2xl font-bold text-slate-900 mt-1 block">
                {stats.overallAvg.toFixed(2)}
                <span className="text-xs font-normal text-slate-500">/10</span>
              </span>
              <span className="inline-block mt-2 text-[10px] bg-green-50 text-green-700 font-bold px-2 py-0.5 rounded border border-green-200">
                Excellent
              </span>
            </div>

            <div className="glass-card border-t-[4px] border-t-green-600 rounded-xl p-4 relative shadow-sm">
              <span className="text-[10px] font-bold text-slate-500 uppercase tracking-wider block">Total Surveys</span>
              <span className="font-display text-2xl font-bold text-slate-900 mt-1 block">{surveys.length}</span>
              <span className="text-[10px] text-slate-500 mt-2 block">All completed logs</span>
            </div>

            <div className="glass-card border-t-[4px] border-t-green-500 rounded-xl p-4 relative shadow-sm">
              <span className="text-[10px] font-bold text-slate-500 uppercase tracking-wider block">Promoters</span>
              <span className="font-display text-2xl font-bold text-slate-900 mt-1 block">
                {stats.promotersPct}%
              </span>
              <span className="inline-block mt-2 text-[10px] bg-green-50 text-green-700 font-bold px-2 py-0.5 rounded border border-green-200">
                {stats.promotersCount}
              </span>
            </div>

            <div className="glass-card border-t-[4px] border-t-yellow-500 rounded-xl p-4 relative shadow-sm">
              <span className="text-[10px] font-bold text-slate-500 uppercase tracking-wider block">Passives</span>
              <span className="font-display text-2xl font-bold text-slate-900 mt-1 block">
                {stats.passivesPct}%
              </span>
              <span className="inline-block mt-2 text-[10px] bg-yellow-50 text-yellow-700 font-bold px-2 py-0.5 rounded border border-yellow-200">
                {stats.passivesCount}
              </span>
            </div>

            <div className="glass-card border-t-[4px] border-t-amber-600 rounded-xl p-4 relative shadow-sm">
              <span className="text-[10px] font-bold text-slate-500 uppercase tracking-wider block">Detractors</span>
              <span className="font-display text-2xl font-bold text-slate-900 mt-1 block">
                {stats.detractorsPct}%
              </span>
              <span className="inline-block mt-2 text-[10px] bg-red-50 text-red-700 font-bold px-2 py-0.5 rounded border border-red-200">
                {stats.detractorsCount}
              </span>
            </div>

            <div className="glass-card rounded-xl p-4 relative shadow-sm">
              <span className="text-[10px] font-bold text-slate-500 uppercase tracking-wider block">Top Advisor</span>
              <span className="font-display text-base font-bold text-slate-900 mt-2 block truncate">{stats.topAdvisor}</span>
              <span className="inline-block mt-2 text-[9px] bg-red-50 text-red-700 font-bold px-2 py-0.5 rounded border border-red-100">
                Avg Rating
              </span>
            </div>

            <div className="glass-card rounded-xl p-4 relative shadow-sm">
              <span className="text-[10px] font-bold text-slate-500 uppercase tracking-wider block">Lowest Param</span>
              <span className="font-display text-xs font-bold text-amber-700 mt-2 block truncate leading-tight">
                {stats.lowestParam}
              </span>
              <span className="inline-block mt-1 text-[9px] bg-amber-50 text-amber-700 font-bold px-2 py-0.5 rounded border border-amber-200">
                Needs Attention
              </span>
            </div>
          </div>

          {/* Performance Averages vs Sentiment Donut */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6" id="overview-secondary-grid">
            <div className="lg:col-span-2 glass-card rounded-xl p-5 shadow-sm">
              <div className="flex justify-between items-center mb-4">
                <div>
                  <h3 className="text-xs font-bold uppercase tracking-wider text-slate-800">Parameter Averages</h3>
                  <p className="text-[10px] text-slate-500">Mean scores out of 10 for each dimension</p>
                </div>
                <span className="text-[10px] text-slate-600 bg-slate-100 border border-slate-200 px-2.5 py-1 rounded">
                  All Advisors
                </span>
              </div>

              <div className="space-y-3.5">
                {Object.entries(stats.paramAverages).map(([label, val]: any) => {
                  const pct = Math.max(10, val * 10);
                  const isLow = val < 9.5;
                  return (
                    <div key={label} className="space-y-1">
                      <div className="flex justify-between text-xs">
                        <span className="font-medium text-slate-600">{label}</span>
                        <span className="font-bold text-slate-900">{val.toFixed(2)}</span>
                      </div>
                      <div className="h-2 bg-slate-200/60 rounded-full overflow-hidden">
                        <div
                          className={`h-full rounded-full transition-all duration-1000 ${
                            isLow ? 'bg-amber-500' : 'bg-red-500'
                          }`}
                          style={{ width: `${pct}%` }}
                        ></div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Donut Chart and Legend */}
            <div className="glass-card rounded-xl p-5 shadow-sm flex flex-col justify-between">
              <div>
                <h3 className="text-xs font-bold uppercase tracking-wider text-slate-800">Customer Sentiment</h3>
                <p className="text-[10px] text-slate-500">Classification of overall feedback</p>
              </div>

              <div className="my-6 flex flex-col items-center gap-4">
                <div className="relative w-36 h-36">
                  {/* Circle SVG */}
                  <svg width="100%" height="100%" viewBox="0 0 160 160">
                    <circle cx="80" cy="80" r="55" fill="none" stroke="rgba(15,23,42,0.06)" strokeWidth="18" />
                    {/* Detractors Arc (Red) */}
                    <circle
                      cx="80"
                      cy="80"
                      r="55"
                      fill="none"
                      stroke="#ef4444"
                      strokeWidth="18"
                      strokeDasharray={`${(stats.detractorsPct / 100) * 345.5} 345.5`}
                      strokeDashoffset="0"
                      transform="rotate(-90 80 80)"
                      className="transition-all duration-1000"
                    />
                    {/* Passives Arc (Yellow) */}
                    <circle
                      cx="80"
                      cy="80"
                      r="55"
                      fill="none"
                      stroke="#f59e0b"
                      strokeWidth="18"
                      strokeDasharray={`${(stats.passivesPct / 100) * 345.5} 345.5`}
                      strokeDashoffset={`-${(stats.detractorsPct / 100) * 345.5}`}
                      transform="rotate(-90 80 80)"
                      className="transition-all duration-1000"
                    />
                    {/* Promoters Arc (Green) */}
                    <circle
                      cx="80"
                      cy="80"
                      r="55"
                      fill="none"
                      stroke="#16a34a"
                      strokeWidth="18"
                      strokeDasharray={`${(stats.promotersPct / 100) * 345.5} 345.5`}
                      strokeDashoffset={`-${((stats.detractorsPct + stats.passivesPct) / 100) * 345.5}`}
                      transform="rotate(-90 80 80)"
                      className="transition-all duration-1000"
                    />
                  </svg>
                  <div className="absolute inset-0 flex flex-col items-center justify-center">
                    <span className="font-display text-2xl font-bold text-slate-800">{stats.promotersPct}%</span>
                    <span className="text-[9px] text-slate-500 uppercase font-semibold">Promoters</span>
                  </div>
                </div>

                <div className="w-full text-xs space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="flex items-center gap-1.5 text-slate-600">
                      <span className="w-2.5 h-2.5 bg-green-500 rounded-full inline-block"></span>
                      Promoters (9-10)
                    </span>
                    <span className="font-bold text-slate-800">{stats.promotersCount}</span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="flex items-center gap-1.5 text-slate-600">
                      <span className="w-2.5 h-2.5 bg-yellow-500 rounded-full inline-block"></span>
                      Passives (7-8)
                    </span>
                    <span className="font-bold text-slate-800">{stats.passivesCount}</span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="flex items-center gap-1.5 text-slate-600">
                      <span className="w-2.5 h-2.5 bg-red-500 rounded-full inline-block"></span>
                      Detractors (&lt;7)
                    </span>
                    <span className="font-bold text-slate-800">{stats.detractorsCount}</span>
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* Monthly Trend & Score Distribution Row */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6" id="overview-tertiary-grid">
            {/* Trend chart */}
            <div className="glass-card rounded-xl p-5 shadow-sm">
              <h3 className="text-xs font-bold uppercase tracking-wider text-slate-800 mb-1">Monthly Score Trend</h3>
              <p className="text-[10px] text-slate-500 mb-6">Average survey satisfaction score per month</p>
  
              <div className="flex gap-4 items-end justify-between h-36 pt-4 border-b border-slate-200/60">
                {Object.entries(stats.monthlyStats).map(([month, data]: any, idx, arr) => {
                  const score = data.count ? Number((data.sum / data.count).toFixed(2)) : 0;
                  const count = data.count;
                  
                  // Score above baseline 9.0 to zoom height
                  const baseline = 9.0;
                  const pct = Math.max(8, ((score - baseline) / 1.0) * 100);
                  const isCurrent = idx === arr.length - 1;
  
                  return (
                    <div key={month} className="flex-1 flex flex-col items-center gap-1.5 group relative">
                      <span className={`text-[9px] font-extrabold transition-opacity ${isCurrent ? 'text-amber-600 font-bold' : 'text-slate-600'}`}>
                        {score || '0.00'}
                      </span>
                      <div
                        className={`w-full rounded-t-md transition-all duration-1000 ${
                          isCurrent
                            ? 'bg-amber-500'
                            : score >= 9.6
                            ? 'bg-red-500'
                            : 'bg-red-500/50'
                        }`}
                        style={{ height: `${pct}px` }}
                      ></div>
                      <span className="text-[9px] text-slate-500 font-medium whitespace-nowrap">{month}</span>
                      <span className="text-[8px] text-slate-600 font-bold group-hover:text-slate-900">{count} srv</span>
                    </div>
                  );
                })}
              </div>
              <div className="mt-3 text-[10px] text-slate-500 flex items-center justify-between">
                <span>Bar height represents rating above 9.0 baseline</span>
                <span>* Jun'26 contains partial data</span>
              </div>
            </div>
  
            {/* Distribution chart */}
            <div className="glass-card rounded-xl p-5 shadow-sm flex flex-col justify-between">
              <div>
                <h3 className="text-xs font-bold uppercase tracking-wider text-slate-800 mb-1">Score Distribution</h3>
                <p className="text-[10px] text-slate-500 mb-6">Grouping by final rounded survey score</p>
              </div>
  
              <div className="flex gap-2 items-end justify-between h-36 border-b border-slate-200/60">
                {stats.scoreDist.map((cnt: number, score: number) => {
                  if (score === 0) return null; // Ignore index 0
                  
                  // Calculate height relative to max count in distribution.
                  // Container is h-36 (144px); use px height, not %, because
                  // the immediate parent (this flex-item div) has no
                  // explicit height for a percentage to resolve against —
                  // that was causing every bar to render at 0px.
                  const maxCount = Math.max(...stats.scoreDist, 1);
                  const containerHeightPx = 144;
                  const minBarPx = cnt > 0 ? 4 : 0; // keep tiny counts visible
                  const heightPx = Math.max(minBarPx, (cnt / maxCount) * containerHeightPx);
                  const isPerfect = score === 10;
                  const isLow = score < 7;
  
                  return (
                    <div key={score} className="flex-1 flex flex-col items-center gap-1 group relative">
                      <span className="text-[8px] text-slate-600 font-bold opacity-0 group-hover:opacity-100 transition-opacity absolute -top-4">
                        {cnt}
                      </span>
                      <div
                        className={`w-full rounded-t-sm transition-all duration-1000 ${
                          isPerfect
                            ? 'bg-green-500'
                            : isLow
                            ? 'bg-red-500'
                            : 'bg-yellow-500'
                        }`}
                        style={{ height: `${heightPx}px` }}
                      ></div>
                      <span className="text-[10px] text-slate-600 font-bold">{score}</span>
                    </div>
                  );
                })}
              </div>
              <div className="mt-4 p-2.5 bg-green-50 border border-green-200 rounded-lg text-[11px] text-green-800 font-medium flex items-center gap-2">
                <Check className="w-4 h-4 text-green-600" />
                Perfect 10s: {stats.scoreDist[10]} surveys ( {Math.round((stats.scoreDist[10] / surveys.length) * 100)}% of total )
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ── Tab: SERVICE ADVISORS ── */}
      {activeTab === 'advisors' && (
        <div className="space-y-6 animate-fade-in" id="tab-advisors">
          {/* Advisor Rankings */}
          <div className="glass-card rounded-xl overflow-hidden shadow-sm border-slate-200/40">
            <div className="p-5 border-b border-slate-200/60">
              <h3 className="text-xs font-bold uppercase tracking-wider text-slate-800">Advisor Rankings</h3>
              <p className="text-[10px] text-slate-500 mt-1">Detailed stats, sentiment mix, and weakest dimensions</p>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead className="bg-slate-50 border-b border-slate-200">
                  <tr>
                    <th className="px-5 py-3 text-slate-600 font-bold uppercase tracking-wider">Rank</th>
                    <th className="px-5 py-3 text-slate-600 font-bold uppercase tracking-wider">Advisor</th>
                    <th className="px-5 py-3 text-slate-600 font-bold uppercase tracking-wider text-center">Surveys</th>
                    <th className="px-5 py-3 text-slate-600 font-bold uppercase tracking-wider text-center">Avg Rating</th>
                    <th className="px-5 py-3 text-slate-600 font-bold uppercase tracking-wider text-center">Promoters</th>
                    <th className="px-5 py-3 text-slate-600 font-bold uppercase tracking-wider text-center">Passives</th>
                    <th className="px-5 py-3 text-slate-600 font-bold uppercase tracking-wider text-center">Detractors</th>
                    <th className="px-5 py-3 text-slate-600 font-bold uppercase tracking-wider">Weakest Dimension</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {stats.advisorStats.map((adv: any, idx: number) => {
                    // Find weakest param (map raw param id -> human-readable label)
                    let weakest = 'Customer Lounge';
                    let min = 11;
                    Object.entries(adv.params).forEach(([p, val]: any) => {
                      if (val < min) {
                        min = val;
                        weakest = PARAM_LABELS[p] || p;
                      }
                    });

                    return (
                      <tr key={adv.name} className="hover:bg-slate-50/50 transition-colors">
                        <td className="px-5 py-3.5 font-bold">
                          <span className={`inline-flex w-5 h-5 items-center justify-center rounded-full text-[10px] font-bold ${
                            idx === 0
                              ? 'bg-amber-100 text-amber-800'
                              : idx === 1
                              ? 'bg-slate-100 text-slate-700'
                              : 'bg-red-50 text-red-600'
                          }`}>
                            {idx + 1}
                          </span>
                        </td>
                        <td className="px-5 py-3.5 font-bold text-slate-800">{adv.name}</td>
                        <td className="px-5 py-3.5 text-center font-medium text-slate-600">{adv.count}</td>
                        <td className="px-5 py-3.5 text-center">
                          <span className={`px-2.5 py-1 rounded-full border text-[11px] font-bold ${scoreBadgeStyle(adv.avg)}`}>
                            {adv.avg.toFixed(2)}
                          </span>
                        </td>
                        <td className="px-5 py-3.5 text-center text-green-600 font-semibold">
                          {adv.promoters} <span className="text-[10px] text-slate-500">({Math.round((adv.promoters/adv.count)*100)}%)</span>
                        </td>
                        <td className="px-5 py-3.5 text-center text-amber-600 font-semibold">
                          {adv.passives} <span className="text-[10px] text-slate-500">({Math.round((adv.passives/adv.count)*100)}%)</span>
                        </td>
                        <td className="px-5 py-3.5 text-center text-red-600 font-semibold">
                          {adv.detractors} <span className="text-[10px] text-slate-500">({Math.round((adv.detractors/adv.count)*100)}%)</span>
                        </td>
                        <td className="px-5 py-3.5">
                          <span className="font-semibold text-slate-700">{weakest}</span>
                          <span className="text-slate-500 text-[10px] ml-1">({min.toFixed(2)})</span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          {/* Advisor Drill Down View */}
          <div className="space-y-4 border-t border-slate-200/60 pt-4">
            <div>
              <h3 className="text-sm font-bold uppercase tracking-wider text-slate-800">Advisor Drill-Down Detail</h3>
              <p className="text-xs text-slate-500">Select an advisor to see their parameter score vs team averages</p>
            </div>

            <div className="flex flex-wrap gap-2">
              {(advisors.length > 0 ? advisors.map(a => a.name) : ['Iqtdar', 'Naeem', 'Bushra', 'Yasir', 'Moazzam']).map(name => (
                <button
                  key={name}
                  onClick={() => setSelectedAdvisor(name)}
                  className={`px-4 py-2 text-xs font-semibold rounded-lg border transition-all cursor-pointer ${
                    selectedAdvisor === name
                      ? 'bg-red-600 text-white border-red-600 shadow-sm font-bold'
                      : 'bg-white text-slate-700 border border-slate-200 hover:border-slate-300 hover:bg-slate-50'
                  }`}
                >
                  {name}
                </button>
              ))}
            </div>

            {activeAdvisorObj && (
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6" id="advisor-drilldown-details">
                {/* Parameter sliders */}
                <div className="glass-card rounded-xl p-5 shadow-sm border-slate-200/40">
                  <div className="flex justify-between items-center mb-4">
                    <h4 className="text-xs font-bold uppercase tracking-wider text-slate-800">
                      {activeAdvisorObj.name}'s Parameter Scores
                    </h4>
                    <span className="text-[10px] text-slate-600 bg-slate-50 px-2 py-1 border border-slate-100 rounded">
                      Guide vertical line = TFM Team Average
                    </span>
                  </div>

                  <div className="space-y-4">
                    {Object.entries(activeAdvisorObj.params).map(([pName, pVal]: any) => {
                      const displayName = PARAM_LABELS[pName] || pName;
                      const teamAvg = stats.paramAverages[displayName] || 9.5;
                      
                      // Normalize heights from 9.0 to 10.0 range for zoom clarity
                      const scorePct = Math.max(5, ((pVal - 9.0) / 1.0) * 100);
                      const teamPct = Math.max(5, ((teamAvg - 9.0) / 1.0) * 100);

                      const color = pVal >= 9.7 ? 'bg-green-500' : pVal >= 9.5 ? 'bg-red-500' : 'bg-amber-500';

                      return (
                        <div key={pName} className="space-y-1">
                          <div className="flex justify-between text-xs">
                            <span className="font-semibold text-slate-600">{displayName}</span>
                            <span className="font-bold text-slate-950">
                              {pVal.toFixed(2)}
                              <span className="text-[10px] font-normal text-slate-500 ml-1">
                                (vs {teamAvg.toFixed(2)} team)
                              </span>
                            </span>
                          </div>
                          <div className="h-4 bg-slate-100 rounded-lg overflow-hidden relative border border-slate-200">
                            <div
                              className={`h-full rounded-lg transition-all duration-1000 ${color}`}
                              style={{ width: `${scorePct}%` }}
                            ></div>
                            {/* Team Benchmark Marker */}
                            <div
                              className="absolute top-0 bottom-0 w-0.5 bg-slate-400 z-10"
                              style={{ left: `${teamPct}%` }}
                              title={`Team average: ${teamAvg}`}
                            ></div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                  <div className="mt-3 text-[10px] text-slate-500">
                    Sliders visual baseline starts at 9.0 out of 10 for fine performance differences.
                  </div>
                </div>

                {/* Performance stats summary */}
                <div className="space-y-4">
                  <div className="glass-card rounded-xl p-5 shadow-sm border-slate-200/40">
                    <h4 className="text-xs font-bold uppercase tracking-wider text-slate-800 mb-4">
                      {activeAdvisorObj.name}'s Sentiment Share
                    </h4>

                    <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                      <div className="bg-slate-50 border border-slate-100 p-3.5 rounded-lg text-center">
                        <span className="text-[22px] font-extrabold block text-slate-900">
                          {activeAdvisorObj.avg.toFixed(2)}
                        </span>
                        <span className="text-[9px] text-slate-500 uppercase font-semibold">Average Rating</span>
                      </div>
                      <div className="bg-slate-50 border border-slate-100 p-3.5 rounded-lg text-center">
                        <span className="text-[22px] font-extrabold block text-slate-900">
                          {activeAdvisorObj.count}
                        </span>
                        <span className="text-[9px] text-slate-500 uppercase font-semibold">Total Surveys</span>
                      </div>
                      <div className="bg-green-50 border border-green-200 p-3.5 rounded-lg text-center">
                        <span className="text-[22px] font-extrabold block text-green-700">
                          {Math.round((activeAdvisorObj.promoters / activeAdvisorObj.count) * 100)}%
                        </span>
                        <span className="text-[9px] text-green-700 uppercase font-semibold">Promoters</span>
                      </div>
                      <div className="bg-red-50 border border-red-200 p-3.5 rounded-lg text-center">
                        <span className="text-[22px] font-extrabold block text-red-700">
                          {Math.round((activeAdvisorObj.detractors / activeAdvisorObj.count) * 100)}%
                        </span>
                        <span className="text-[9px] text-red-700 uppercase font-semibold">Detractors</span>
                      </div>
                    </div>
                  </div>

                  <div className="glass-card rounded-xl p-5 shadow-sm border-slate-200/40">
                    <h4 className="text-xs font-bold uppercase tracking-wider text-slate-800 mb-3">
                      Performance Highlights
                    </h4>
                    
                    {(() => {
                      const paramsList = Object.entries(activeAdvisorObj.params).map(([k, v]) => [
                        PARAM_LABELS[k] || k,
                        v
                      ]) as [string, number][];
                      const best = [...paramsList].sort((a, b) => b[1] - a[1])[0];
                      const worst = [...paramsList].sort((a, b) => a[1] - b[1])[0];

                      // If every parameter is tied (e.g. a single survey with
                      // all 10s), best and worst are the same value — showing
                      // a "GAP / opportunity for improvement" card in that
                      // case is misleading. Show one consistent-performance
                      // message instead of a fake TOP/GAP pair.
                      const isTied = best[1] === worst[1];

                      if (isTied) {
                        return (
                          <div className="flex gap-3 items-start p-3 bg-green-50 border-l-[4px] border-l-green-600 rounded-r-lg">
                            <span className="text-green-800 font-bold text-xs bg-green-100 border border-green-200 px-2 py-1 rounded uppercase">
                              EVEN
                            </span>
                            <div>
                              <span className="font-bold text-xs block text-green-800">Consistent across all dimensions</span>
                              <p className="text-[11px] text-green-700 mt-0.5">
                                Every tracked parameter averages <strong>{best[1].toFixed(2)}</strong>
                                {activeAdvisorObj.count === 1
                                  ? ' — based on a single survey so far, with no variation to flag as a gap.'
                                  : ' — no standout gap to flag yet.'}
                              </p>
                            </div>
                          </div>
                        );
                      }

                      return (
                        <div className="space-y-3">
                          <div className="flex gap-3 items-start p-3 bg-green-50 border-l-[4px] border-l-green-600 rounded-r-lg">
                            <span className="text-green-800 font-bold text-xs bg-green-100 border border-green-200 px-2 py-1 rounded uppercase">
                              TOP
                            </span>
                            <div>
                              <span className="font-bold text-xs block text-green-800">{best[0]}</span>
                              <p className="text-[11px] text-green-700 mt-0.5">
                                Consistently strongest performing dimension with a mean score of <strong>{best[1].toFixed(2)}</strong>
                              </p>
                            </div>
                          </div>

                          <div className="flex gap-3 items-start p-3 bg-amber-50 border-l-[4px] border-l-amber-600 rounded-r-lg">
                            <span className="text-amber-800 font-bold text-xs bg-amber-100 border border-amber-200 px-2 py-1 rounded uppercase">
                              GAP
                            </span>
                            <div>
                              <span className="font-bold text-xs block text-amber-800">{worst[0]}</span>
                              <p className="text-[11px] text-amber-700 mt-0.5">
                                Current primary opportunity for improvement with an average of <strong>{worst[1].toFixed(2)}</strong>
                              </p>
                            </div>
                          </div>
                        </div>
                      );
                    })()}
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ── Tab: PARAMETER ANALYSIS ── */}
      {activeTab === 'parameters' && (
        <div className="space-y-6 animate-fade-in" id="tab-parameters">
          {/* Heatmap Grid */}
          <div className="glass-card rounded-xl overflow-hidden shadow-sm border-slate-200/40">
            <div className="p-5 border-b border-slate-200/60">
              <h3 className="text-xs font-bold uppercase tracking-wider text-slate-800">Advisor × Parameter Heatmap</h3>
              <p className="text-[10px] text-slate-500 mt-1">Green indicates high score; yellow/orange indicates warning; red indicates focus gap</p>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-center border-collapse">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 uppercase tracking-wider font-bold">
                    <th className="px-4 py-3.5 text-left font-semibold">Advisor</th>
                    {HEATMAP_PARAMS.map(p => (
                      <th key={p.key} className="px-3 py-3.5" title={p.label}>{p.header}</th>
                    ))}
                    <th className="px-4 py-3.5 font-bold bg-slate-100 text-slate-800 border-l border-slate-200">Overall</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {stats.advisorStats.map((adv: any) => (
                    <tr key={adv.name} className="hover:bg-slate-50/50 transition-colors">
                      <td className="px-4 py-3.5 font-bold text-left text-slate-800 bg-slate-50">{adv.name}</td>
                      {HEATMAP_PARAMS.map(p => {
                        const val = adv.params[p.key] || 0;
                        return (
                          <td key={p.key} className={`px-3 py-3.5 ${getHeatmapColor(val).bg} ${getHeatmapColor(val).text}`}>
                            {val.toFixed(2)}
                          </td>
                        );
                      })}
                      <td className={`px-4 py-3.5 font-bold bg-slate-50/50 text-slate-900 border-l border-slate-200 ${getHeatmapColor(adv.avg).text}`}>
                        {adv.avg.toFixed(2)}
                      </td>
                    </tr>
                  ))}
                  {/* Overall Team Row */}
                  <tr className="border-t border-slate-300 font-bold">
                    <td className="px-4 py-3.5 text-left text-slate-900 bg-slate-100/80 uppercase tracking-wider">Overall Average</td>
                    {HEATMAP_PARAMS.map(p => {
                      const avg = stats.paramAverages[p.label] || 0;
                      return (
                        <td key={p.key} className="px-3 py-3.5 text-slate-900 bg-slate-100/80">
                          {avg.toFixed(2)}
                        </td>
                      );
                    })}
                    <td className="px-4 py-3.5 text-red-900 bg-red-50 border border-red-200 font-extrabold">{stats.overallAvg.toFixed(2)}</td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-6" id="parameters-low-scores">
            {/* Low Rating Frequency */}
            <div className="glass-card rounded-xl p-5 shadow-sm border-slate-200/40">
              <h3 className="text-xs font-bold uppercase tracking-wider text-slate-800 mb-1">
                Low Rating Frequency
              </h3>
              <p className="text-[10px] text-slate-500 mb-4">Total number of survey ratings strictly below 7</p>

              <div className="space-y-3.5">
                {[
                  { key: 'recommendLikelihood', label: 'Recommend Outlet / Dealer' },
                  { key: 'repeatVisitLikelihood', label: 'Repeat Visit Likelihood' },
                  { key: 'timelyHandover', label: 'Timely Handover Process' },
                  { key: 'advisorCourtesy', label: 'Service Advisor Courtesy' },
                  { key: 'advisorExplanation', label: 'Advisor Explanation Quality' },
                  { key: 'loungeComfort', label: 'Waiting Lounge Comfort' },
                  { key: 'repairQuality', label: 'Overall Repair Quality' },
                  { key: 'onTimeDelivery', label: 'On-Time Vehicle Delivery' },
                ].map(param => {
                  const cnt = stats.lowScoreCountByParam[param.key as keyof typeof stats.lowScoreCountByParam] || 0;
                  
                  // Simple scaling bar
                  const maxLowCount = Math.max(...(Object.values(stats.lowScoreCountByParam) as number[]), 1);
                  const widthPct = (cnt / maxLowCount) * 100;

                  return (
                    <div key={param.key} className="space-y-1">
                      <div className="flex justify-between text-xs font-semibold">
                        <span className="text-slate-600">{param.label}</span>
                        <span className="text-red-600 font-bold">{cnt} occurrences</span>
                      </div>
                      <div className="h-1.5 bg-slate-100 rounded overflow-hidden border border-slate-200">
                        <div
                          className="h-full bg-amber-500 rounded transition-all duration-1000"
                          style={{ width: `${widthPct}%` }}
                        ></div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Parameter takeaways */}
            <div className="glass-card rounded-xl p-5 shadow-sm border-slate-200/40 space-y-4">
              <div>
                <h3 className="text-xs font-bold uppercase tracking-wider text-slate-800">CRM Insights & Actions</h3>
                <p className="text-[10px] text-slate-500 font-medium">Analysis extracted from low-score reviews</p>
              </div>

              <div className="space-y-3 text-xs leading-relaxed">
                {surveys.length === 0 ? (
                  <div className="text-slate-400 text-center py-6">
                    No surveys yet — insights will appear once feedback is submitted.
                  </div>
                ) : (
                  <>
                    {parameterInsights.worst.length === 0 && (
                      <div className="p-3 bg-green-50 rounded-lg border-l-4 border-l-green-600">
                        <span className="font-bold text-green-800 block text-[11px]">No Low-Score Gaps Detected</span>
                        <p className="text-slate-700 text-[11px] mt-0.5">
                          Every parameter is currently averaging above the low-score threshold across all submitted surveys.
                        </p>
                      </div>
                    )}
                    {parameterInsights.worst.map((p: any, idx: number) => (
                      <div
                        key={p.id}
                        className={`p-3 rounded-lg border-l-4 ${idx === 0 ? 'bg-red-50 border-l-red-600' : 'bg-amber-50 border-l-amber-600'}`}
                      >
                        <span className={`font-bold block text-[11px] ${idx === 0 ? 'text-red-800' : 'text-amber-800'}`}>
                          {p.label}
                        </span>
                        <p className="text-slate-700 text-[11px] mt-0.5">
                          {p.lowCount} survey{p.lowCount === 1 ? '' : 's'} scored this parameter below 7, the top {idx === 0 ? '' : 'second-'}largest gap across all tracked dimensions. Recommend reviewing recent remarks tagged with this issue.
                        </p>
                      </div>
                    ))}

                    {parameterInsights.best && (
                      <div className="p-3 bg-blue-50 rounded-lg border-l-4 border-l-blue-600">
                        <span className="font-bold text-blue-800 block text-[11px]">{parameterInsights.best.label}</span>
                        <p className="text-slate-700 text-[11px] mt-0.5">
                          Strongest performing dimension with a team average of <strong>{parameterInsights.best.avg.toFixed(2)}</strong> and only {parameterInsights.best.lowCount} low score{parameterInsights.best.lowCount === 1 ? '' : 's'}. Current benchmark to maintain.
                        </p>
                      </div>
                    )}
                  </>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ── Tab: TRENDS ── */}
      {activeTab === 'trends' && (
        <div className="space-y-6 animate-fade-in" id="tab-trends">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6" id="trends-charts-row">
            {/* Monthly Volume */}
            <div className="glass-card rounded-xl p-5 shadow-sm border-slate-200/40">
              <h3 className="text-xs font-bold uppercase tracking-wider text-slate-800 mb-1">
                Monthly Survey Volume
              </h3>
              <p className="text-[10px] text-slate-500 mb-6">Total number of survey logs per operational month</p>

              <div className="flex gap-6 items-end justify-center h-40 pt-6 border-b border-slate-200">
                {(() => {
                  const entries = Object.entries(stats.monthlyStats) as [string, any][];
                  const maxCount = Math.max(...entries.map(([, d]) => d.count), 1);
                  const trackHeightPx = 110; // leaves headroom in the h-40 (160px) container
                  return entries.map(([month, data], idx, arr) => {
                    const cnt = data.count;
                    const ratio = cnt > 0 ? Math.max(0.05, cnt / maxCount) : 0;
                    const isCurrent = idx === arr.length - 1;

                    return (
                      <div key={month} className="flex flex-col items-center gap-1.5" style={{ width: 52 }}>
                        <span className={`text-[10px] font-extrabold ${isCurrent ? 'text-amber-600 font-bold' : 'text-slate-600'}`}>
                          {cnt}
                        </span>
                        <div
                          className="relative w-full rounded-lg bg-slate-100/60 overflow-hidden"
                          style={{ height: trackHeightPx }}
                        >
                          <div
                            className={`absolute bottom-0 left-0 w-full h-full rounded-lg origin-bottom transition-transform ease-out ${
                              isCurrent ? 'bg-gradient-to-t from-amber-600 to-amber-400' : 'bg-gradient-to-t from-red-600 to-red-400'
                            }`}
                            style={{
                              transform: `scaleY(${chartsMounted ? ratio : 0})`,
                              transitionDuration: '700ms',
                              transitionDelay: `${idx * 90}ms`,
                            }}
                          ></div>
                        </div>
                        <span className="text-[10px] text-slate-500 font-medium">{month}</span>
                      </div>
                    );
                  });
                })()}
              </div>
              <p className="mt-3 text-[10px] text-slate-500">
                {monthlyInsight
                  ? `Operational volume peaked in ${monthlyInsight.peakVolume.month} with ${monthlyInsight.peakVolume.count} surveys.`
                  : 'Volume trend will populate once surveys span more than one month.'}
              </p>
            </div>

            {/* Monthly Variance Panel */}
            <div className="glass-card rounded-xl p-5 shadow-sm border-slate-200/40 space-y-4">
              <div className="flex items-center gap-2 text-amber-800 font-bold text-xs bg-amber-50 border border-amber-200 px-3 py-1.5 rounded-lg">
                <AlertTriangle className="w-5 h-5 text-amber-600 flex-shrink-0" />
                <span>Monthly Variance Analysis</span>
              </div>

              {!monthlyInsight ? (
                <p className="text-xs text-slate-500 leading-relaxed">
                  Not enough monthly data yet to compare trends. This panel will populate once surveys exist across two or more months.
                </p>
              ) : (
                <>
                  <p className="text-xs text-slate-700 leading-relaxed">
                    <strong>{monthlyInsight.peakVolume.month}</strong> had the highest survey volume ({monthlyInsight.peakVolume.count} surveys).{' '}
                    {monthlyInsight.lowestScore.month === monthlyInsight.peakVolume.month
                      ? 'It also recorded the lowest average score of any month, which may be worth investigating for capacity-related causes.'
                      : `The lowest average score was recorded in ${monthlyInsight.lowestScore.month} (${monthlyInsight.lowestScore.avg?.toFixed(2)}).`}
                  </p>

                  <div className="space-y-3.5 text-xs">
                    <div className="flex gap-2 items-start">
                      <span className="inline-block px-1.5 py-0.5 bg-red-100 text-red-800 rounded font-bold">↓</span>
                      <p className="text-slate-700">
                        <strong>Lowest scoring month:</strong> {monthlyInsight.lowestScore.month} averaged {monthlyInsight.lowestScore.avg?.toFixed(2)}/10 across {monthlyInsight.lowestScore.count} surveys.
                      </p>
                    </div>
                    <div className="flex gap-2 items-start">
                      <span className="inline-block px-1.5 py-0.5 bg-green-100 text-green-800 rounded font-bold">↑</span>
                      <p className="text-slate-700">
                        <strong>Highest scoring month:</strong> {monthlyInsight.highestScore.month} averaged {monthlyInsight.highestScore.avg?.toFixed(2)}/10, the strongest result in the dataset.
                      </p>
                    </div>
                  </div>
                </>
              )}
            </div>
          </div>

          {/* Volume share by month table */}
          <div className="glass-card rounded-xl overflow-hidden shadow-sm border-slate-200/40">
            <div className="p-5 border-b border-slate-200/60">
              <h3 className="text-xs font-bold uppercase tracking-wider text-slate-800">Advisor Survey Share by Month</h3>
              <p className="text-[10px] text-slate-500 mt-1">Relative workload share (total survey count) per advisor</p>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 uppercase font-bold text-[10px]">
                  <tr>
                    <th className="px-5 py-3">Advisor</th>
                    {Object.keys(stats.monthlyStats).map((m, idx, arr) => {
                      const isCurrent = idx === arr.length - 1;
                      return (
                        <th key={m} className={`px-3 py-3 text-center ${isCurrent ? 'bg-amber-50/50' : ''}`}>
                          {m}{isCurrent ? ' ⚠️' : ''}
                        </th>
                      );
                    })}
                    <th className="px-5 py-3 text-center font-bold">Total</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {stats.advisorStats.map((adv: any) => {
                    const months = Object.keys(stats.monthlyStats);
                    return (
                      <tr key={adv.name} className="hover:bg-slate-50/50 transition-colors">
                        <td className="px-5 py-3.5 font-bold text-slate-800 bg-slate-50">{adv.name}</td>
                        {months.map((m, idx) => {
                           const isCurrent = idx === months.length - 1;
                           const mData = stats.monthlyStats[m];
                           const totalM = mData ? mData.count : 0;

                           // Bucket this advisor's surveys by their own timestamp's month, matched dynamically
                           const count = surveys.filter(s => {
                             if (s.advisorName !== adv.name) return false;
                             const sDate = new Date(s.timestamp);
                             const sLabel = `${sDate.toLocaleString('en-US', { month: 'short' })}'${String(sDate.getFullYear()).slice(-2)}`;
                             return sLabel === m;
                           }).length;

                           const pct = totalM > 0 ? Math.round((count / totalM) * 100) : 0;

                           return (
                             <td key={m} className={`px-3 py-3.5 text-center font-medium ${isCurrent ? 'bg-amber-50/50 font-semibold text-amber-800' : 'text-slate-600'}`}>
                               {count}
                               <span className="text-[9px] text-slate-500 font-normal ml-0.5">({pct}%)</span>
                             </td>
                           );
                        })}
                        <td className="px-5 py-3.5 text-center font-bold text-slate-800 bg-slate-50">{adv.count}</td>
                      </tr>
                    );
                  })}
                  {/* Totals row */}
                  <tr className="bg-slate-50 font-bold border-t border-slate-200">
                    <td className="px-5 py-3.5 text-slate-700 bg-slate-50">Total</td>
                    {Object.keys(stats.monthlyStats).map((m, idx, arr) => {
                      const isCurrent = idx === arr.length - 1;
                      const totalM = stats.monthlyStats[m] ? stats.monthlyStats[m].count : 0;
                      return (
                        <td key={m} className={`px-3 py-3.5 text-center ${isCurrent ? 'bg-amber-100 text-amber-900 font-extrabold' : 'text-slate-600 bg-slate-50'}`}>
                          {totalM}
                        </td>
                      );
                    })}
                    <td className="px-5 py-3.5 text-center text-red-700 font-extrabold bg-red-50">{surveys.length}</td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* ── Tab: VOC & VERBATIMS ── */}
      {activeTab === 'voc' && (
        <div className="space-y-6 animate-fade-in" id="tab-voc">
          {surveys.length === 0 ? (
            <div className="glass-card rounded-xl p-8 text-center border-slate-200/40">
              <MessageSquare className="w-12 h-12 text-slate-350 mx-auto mb-3 opacity-60" />
              <h3 className="text-sm font-bold text-slate-700">No Feedback Available</h3>
              <p className="text-xs text-slate-500 mt-1">There are no surveys in the database to generate VOC insights and issues.</p>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6" id="voc-themes-row">
              {/* Complaint themes */}
              <div className="glass-card rounded-xl p-5 shadow-sm border-slate-200/40">
                <h3 className="text-xs font-bold uppercase tracking-wider text-slate-800 mb-1">
                  Top Complaint Themes
                </h3>
                <p className="text-[10px] text-slate-500 mb-4">Recurring negative comments in text remarks</p>

                <div className="space-y-3.5 text-xs">
                  {complaintThemes.length === 0 ? (
                    <div className="text-slate-400 text-center py-6">
                      No significant complaint themes detected.
                    </div>
                  ) : (
                    complaintThemes.map((item, i) => (
                      <div key={i} className="space-y-1">
                        <div className="flex justify-between font-semibold">
                          <span className="text-slate-600">{item.label}</span>
                          <span className="text-slate-900">{item.count} mentions</span>
                        </div>
                        <div className="h-1.5 bg-slate-100 rounded overflow-hidden">
                          <div className={`h-full rounded ${item.color}`} style={{ width: `${item.pct}%` }}></div>
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </div>

              {/* Positive themes */}
              <div className="glass-card rounded-xl p-5 shadow-sm border-slate-200/40 space-y-4">
                <div>
                  <h3 className="text-xs font-bold uppercase tracking-wider text-slate-800 mb-1">
                    Key Positive Themes
                  </h3>
                  <p className="text-[10px] text-slate-500">Loyalty triggers and strengths mentioned</p>
                </div>

                <div className="space-y-3.5 text-xs">
                  {positiveThemes.length === 0 ? (
                    <div className="text-slate-400 text-center py-6">
                      No positive feedback themes detected yet.
                    </div>
                  ) : (
                    positiveThemes.map((item, i) => (
                      <div key={i} className="space-y-1">
                        <div className="flex justify-between font-semibold text-green-800">
                          <span>{item.label}</span>
                          <span>{item.count}</span>
                        </div>
                        <div className="h-1.5 bg-slate-100 rounded overflow-hidden">
                          <div className="h-full bg-green-500 rounded" style={{ width: `${item.pct}%` }}></div>
                        </div>
                      </div>
                    ))
                  )}
                </div>

                <div className="bg-green-50 p-3.5 border border-green-200 rounded-lg text-xs leading-relaxed text-green-800">
                  <span className="font-bold block text-[11px] text-green-900">Brand Loyalty Signals</span>
                  Multiple customers highlighted switching to Al-Bashir from competitor workshops, visiting since 2007–2016, or traveling from far areas specifically for Al-Bashir service.
                </div>
              </div>
            </div>
          )}

          {/* Notable Verbatims */}
          <div className="glass-card rounded-xl p-5 shadow-sm border-slate-200/40 space-y-4">
            <div>
              <h3 className="text-xs font-bold uppercase tracking-wider text-slate-800">Notable Customer Verbatims</h3>
              <p className="text-[10px] text-slate-500">High-priority feedback logs requiring management attention</p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4" id="voc-verbatim-list">
              {(() => {
                const flagged = surveys
                  .filter(s => s.remarks && getSurveyAvg(s) < 7.0)
                  .slice(0, 10);

                if (flagged.length === 0) {
                  return (
                    <div className="md:col-span-2 flex flex-col items-center justify-center text-center py-8 gap-2 bg-green-50 border border-green-200 rounded-lg">
                      <Check className="w-6 h-6 text-green-600" />
                      <span className="text-xs font-bold text-green-800">No detractor feedback to review</span>
                      <span className="text-[11px] text-green-700 max-w-sm">
                        Every remark currently on file is attached to a survey scoring 7.0 or higher.
                        This panel will populate automatically as soon as a low-scoring survey includes a remark.
                      </span>
                    </div>
                  );
                }

                return flagged.map((s, idx) => {
                  const sAvg = getSurveyAvg(s);
                  return (
                    <div
                      key={s.id}
                      className="bg-slate-50 border border-slate-200/60 rounded-lg p-3.5 flex gap-3 items-start hover:border-red-300 transition-colors"
                    >
                      <div className="bg-red-50 border border-red-200 px-2 py-1.5 rounded text-center text-red-700 text-xs font-black min-w-[50px] flex-shrink-0">
                        {sAvg.toFixed(1)} <span className="block text-[8px] font-normal text-red-600 uppercase">Avg</span>
                      </div>
                      <div className="space-y-1 flex-1">
                        <div className="flex justify-between items-center flex-wrap gap-x-2">
                          <span className="text-xs font-bold text-slate-800">
                            {s.customerName} ({s.regNumber})
                          </span>
                          <span className="text-[9px] text-slate-600 bg-slate-100 px-1.5 py-0.5 rounded border border-slate-200">
                            Advisor: {s.advisorName}
                          </span>
                        </div>
                        <p className="text-xs text-slate-600 italic leading-relaxed">"{s.remarks}"</p>
                        <span className="text-[9px] text-slate-400 block pt-1">
                          Date: {new Date(s.timestamp).toLocaleDateString()}
                        </span>
                      </div>
                    </div>
                  );
                });
              })()}
            </div>
          </div>
        </div>
      )}

      {/* ── Tab: ADMIN / RAW ENTRIES ── */}
      {activeTab === 'entries' && (
        <div className="space-y-4 animate-fade-in" id="tab-entries">
          {/* Header & Filters card */}
          <div className="glass-card rounded-xl p-5 shadow-sm border-slate-200/40 space-y-4">
            <div className="flex justify-between items-center flex-wrap gap-4">
              <div>
                <h3 className="text-xs font-bold uppercase tracking-wider text-slate-800">Survey Database Admin Log</h3>
                <p className="text-[10px] text-slate-500">Search, filter, inspect, or remove individual logs to test system responsiveness</p>
              </div>
              <span className="text-xs font-bold bg-slate-100 border border-slate-200 text-slate-800 px-3 py-1.5 rounded">
                Database Store: {filteredSurveys.length} of {surveys.length} entries shown
              </span>
            </div>

            <div className="flex flex-col md:flex-row gap-3">
              {/* Search input */}
              <div className="flex-1 relative">
                <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-3.5" />
                <input
                  type="text"
                  placeholder="Search customer, registration number, remarks..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="w-full pl-10 pr-4 py-2.5 text-xs bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-slate-300 text-slate-800 placeholder-slate-400 shadow-inner"
                  id="admin-search-input"
                />
              </div>

              {/* Sentiment filter */}
              <div className="flex gap-1 bg-slate-50 p-1 rounded-lg border border-slate-200">
                {[
                  { id: 'all', label: 'All Rating Classes' },
                  { id: 'promoters', label: 'Promoters (9-10)' },
                  { id: 'passives', label: 'Passives (7-8)' },
                  { id: 'detractors', label: 'Detractors (<7)' },
                ].map(opt => (
                  <button
                    key={opt.id}
                    onClick={() => setFilterSentiment(opt.id as any)}
                    className={`px-3 py-1.5 text-xs font-medium rounded-md transition-all cursor-pointer ${
                      filterSentiment === opt.id
                        ? 'bg-white text-slate-800 font-bold border border-slate-200/60 shadow-sm'
                        : 'text-slate-600 hover:text-slate-850'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Table list */}
          <div className="glass-card rounded-xl overflow-hidden shadow-sm border-slate-200/40">
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left" id="admin-entries-table">
                <thead className="bg-slate-50 border-b border-slate-200">
                  <tr className="text-slate-600 uppercase tracking-wider text-[10px] font-bold">
                    <th className="px-5 py-3">Customer (Plate)</th>
                    <th className="px-5 py-3">Advisor</th>
                    {HEATMAP_PARAMS.map(p => (
                      <th key={p.key} className="px-3 py-3 text-center" title={p.label}>{p.header.replace(/^Q\d+:\s*/, '')}</th>
                    ))}
                    <th className="px-5 py-3 text-center font-bold bg-slate-100 text-slate-800 border-l border-slate-200">Avg</th>
                    <th className="px-5 py-3">VOC Remarks</th>
                    <th className="px-5 py-3 text-center">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredSurveys.slice(0, 100).map((s) => {
                    const avg = getSurveyAvg(s);
                    const isDeleting = deletingId === s.id;
                    return (
                      <tr key={s.id} className="hover:bg-slate-50/50 transition-colors">
                        <td className="px-5 py-3 font-bold text-slate-800">
                          {s.customerName}
                          <span className="block text-[10px] text-slate-500 font-bold uppercase">{s.regNumber}</span>
                        </td>
                        <td className="px-5 py-3 font-medium text-slate-600">{s.advisorName}</td>
                        {HEATMAP_PARAMS.map(p => {
                          const val = s[p.key as keyof Survey] as number || 0;
                          return (
                            <td key={p.key} className="px-3 py-3 text-center font-bold text-slate-700">{val}</td>
                          );
                        })}
                        <td className="px-5 py-3 text-center bg-slate-50 border-l border-slate-200">
                          <span className={`px-2 py-0.5 rounded-full text-[11px] font-bold border ${scoreBadgeStyle(avg)}`}>
                            {avg.toFixed(2)}
                          </span>
                        </td>
                        <td className="px-5 py-3 max-w-[200px] truncate text-slate-600 italic" title={s.remarks}>
                          {s.remarks || '—'}
                        </td>
                        <td className="px-5 py-3 text-center">
                          <button
                            disabled={isDeleting}
                            onClick={() => handleDelete(s.id)}
                            className="p-1 text-red-600 hover:text-red-800 disabled:text-slate-300 rounded hover:bg-slate-100 cursor-pointer"
                            title="Delete survey"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                  {filteredSurveys.length === 0 && (
                    <tr>
                      <td colSpan={12} className="px-5 py-8 text-center text-slate-500 font-medium">
                        No surveys found matching filter parameters.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
            {filteredSurveys.length > 100 && (
              <div className="bg-slate-50 p-3 text-center text-xs text-slate-500 border-t border-slate-200 font-semibold">
                Only showing the 100 latest logs in Admin view for rendering speed. All {surveys.length} records are used in dashboard summaries.
              </div>
            )}
          </div>
        </div>
      )}

      {activeTab === 'questions' && (
        <div className="space-y-6 animate-fade-in" id="questions-management-tab">
          <div className="glass-card rounded-2xl p-6 shadow-sm">
            <div className="flex justify-between items-center mb-6">
              <div>
                <h3 className="text-sm font-bold uppercase tracking-wider text-slate-800">Survey Question Catalog</h3>
                <p className="text-[11px] text-slate-500">Configure customer satisfaction indicators. Changes here dynamically update the Customer Portal and CRM metrics.</p>
              </div>
              <button
                onClick={() => {
                  setEditingQuestion(null);
                  setQuestionHeader('');
                  setQuestionLabel('');
                  setQuestionDesc('');
                  setIsAddingQuestion(true);
                  setQuestionError('');
                  setQuestionSuccess('');
                }}
                className="inline-flex items-center gap-1.5 px-4 py-2 bg-toyota-red hover:bg-toyota-red-dark text-white text-xs font-bold rounded-lg transition-colors cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                Add Indicator
              </button>
            </div>

            {questionSuccess && (
              <div className="p-3 mb-4 bg-green-50 border border-green-200 text-green-700 text-xs font-semibold rounded-lg flex items-center gap-2">
                <Check className="w-4 h-4" />
                {questionSuccess}
              </div>
            )}

            {questionError && (
              <div className="p-3 mb-4 bg-red-50 border border-red-200 text-red-600 text-xs font-semibold rounded-lg flex items-center gap-2">
                <AlertTriangle className="w-4 h-4" />
                {questionError}
              </div>
            )}

            {/* Questions Table/Cards */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {questions.map((q, idx) => (
                <div key={q.id} className="p-4 border border-slate-200/60 rounded-xl bg-slate-50/50 hover:bg-slate-50 transition-colors flex flex-col justify-between">
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between">
                      <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">
                        Question #{idx + 1} ({q.id})
                      </span>
                      <div className="flex items-center gap-1">
                        <button
                          onClick={() => {
                            setEditingQuestion(q);
                            setQuestionHeader(q.header);
                            setQuestionLabel(q.label);
                            setQuestionDesc(q.desc);
                            setIsAddingQuestion(false);
                            setQuestionError('');
                            setQuestionSuccess('');
                          }}
                          className="p-1 text-slate-500 hover:text-blue-600 transition-colors"
                          title="Edit Question"
                        >
                          <Edit className="w-3.5 h-3.5" />
                        </button>
                        <button
                          onClick={() => handleDeleteQuestion(q.id)}
                          className="p-1 text-slate-500 hover:text-toyota-red transition-colors"
                          title="Delete Question"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                    <div className="text-xs font-bold text-slate-800 flex items-baseline gap-2">
                      <span className="text-xs bg-slate-200 text-slate-700 font-semibold px-2 py-0.5 rounded">
                        {q.header}
                      </span>
                      <span>{q.label}</span>
                    </div>
                    <p className="text-[11px] text-slate-500 leading-relaxed">
                      {q.desc || <span className="italic text-slate-400">No descriptive guideline text provided.</span>}
                    </p>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Slide-over or persistent Modal/Card for Add/Edit */}
          {(isAddingQuestion || editingQuestion) && (
            <div className="glass-card rounded-2xl p-6 shadow-sm border border-slate-200 space-y-4">
              <div className="flex justify-between items-center border-b border-slate-100 pb-3">
                <h4 className="text-xs font-extrabold uppercase tracking-wider text-slate-800">
                  {isAddingQuestion ? 'Add New Survey Question' : 'Edit Question Details'}
                </h4>
                <button
                  onClick={() => {
                    setIsAddingQuestion(false);
                    setEditingQuestion(null);
                  }}
                  className="p-1 text-slate-400 hover:text-slate-600"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <form onSubmit={handleQuestionSubmit} className="space-y-4">
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div className="space-y-1.5">
                    <label className="text-xs font-semibold text-slate-700">
                      Short Header <span className="text-toyota-red">*</span>
                    </label>
                    <input
                      type="text"
                      required
                      value={questionHeader}
                      onChange={(e) => setQuestionHeader(e.target.value)}
                      placeholder="e.g. Q1: Rec Outlet"
                      className="w-full p-2.5 text-xs text-slate-800 bg-white border border-gray-200 rounded-lg focus:outline-none focus:border-toyota-red"
                    />
                    <p className="text-[10px] text-slate-400">Used for column headings & charts.</p>
                  </div>

                  <div className="space-y-1.5">
                    <label className="text-xs font-semibold text-slate-700">
                      Full Question Label <span className="text-toyota-red">*</span>
                    </label>
                    <input
                      type="text"
                      required
                      value={questionLabel}
                      onChange={(e) => setQuestionLabel(e.target.value)}
                      placeholder="e.g. Recommend Outlet / Dealer"
                      className="w-full p-2.5 text-xs text-slate-800 bg-white border border-gray-200 rounded-lg focus:outline-none focus:border-toyota-red"
                    />
                    <p className="text-[10px] text-slate-400">The primary prompt shown to customers.</p>
                  </div>
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-slate-700">
                    Description / Guideline Text
                  </label>
                  <textarea
                    value={questionDesc}
                    onChange={(e) => setQuestionDesc(e.target.value)}
                    placeholder="e.g. How likely is it that you would recommend our outlet/dealer to family or friends?"
                    className="w-full h-20 p-2.5 text-xs text-slate-800 bg-white border border-gray-200 rounded-lg focus:outline-none focus:border-toyota-red"
                  />
                  <p className="text-[10px] text-slate-400">Displays underneath the parameter slider to clarify meaning.</p>
                </div>

                <div className="flex justify-end gap-2.5 pt-2">
                  <button
                    type="button"
                    onClick={() => {
                      setIsAddingQuestion(false);
                      setEditingQuestion(null);
                    }}
                    className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-xs rounded-lg transition-colors cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className="px-5 py-2 bg-toyota-red hover:bg-toyota-red-dark text-white font-bold text-xs rounded-lg transition-colors cursor-pointer"
                  >
                    {isAddingQuestion ? 'Add Indicator' : 'Save Changes'}
                  </button>
                </div>
              </form>
            </div>
          )}
        </div>
      )}

      {activeTab === 'manage_advisors' && (
        <div className="space-y-6 animate-fade-in" id="advisors-management-tab">
          <div className="glass-card rounded-2xl p-6 shadow-sm">
            <div className="flex justify-between items-center mb-6">
              <div>
                <h3 className="text-sm font-bold uppercase tracking-wider text-slate-800">Al-Bashir Group <span className="text-red-600">Sales</span> Service Advisors</h3>
                <p className="text-[11px] text-slate-500">Configure active Service Advisors on the CRM Dashboard and Customer Portal dropdown dynamically.</p>
              </div>
              <button
                onClick={() => {
                  setIsAddingAdvisor(prev => !prev);
                  setAdvisorError('');
                  setAdvisorSuccess('');
                }}
                className="inline-flex items-center gap-1.5 px-4 py-2 bg-toyota-red hover:bg-toyota-red-dark text-white text-xs font-bold rounded-lg transition-colors cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                Add Advisor
              </button>
            </div>

            {advisorSuccess && (
              <div className="p-3 mb-4 bg-green-50 border border-green-200 text-green-700 text-xs font-semibold rounded-lg flex items-center gap-2">
                <Check className="w-4 h-4" />
                {advisorSuccess}
              </div>
            )}

            {advisorError && (
              <div className="p-3 mb-4 bg-red-50 border border-red-200 text-red-600 text-xs font-semibold rounded-lg flex items-center gap-2">
                <AlertTriangle className="w-4 h-4" />
                {advisorError}
              </div>
            )}

            {/* Add Advisor Form */}
            {isAddingAdvisor && (
              <form onSubmit={handleAdvisorSubmit} className="mb-6 p-4 border border-slate-200/60 rounded-xl bg-slate-50/50 space-y-4">
                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-slate-700">
                    Service Advisor Name <span className="text-toyota-red">*</span>
                  </label>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      required
                      value={newAdvisorName}
                      onChange={(e) => setNewAdvisorName(e.target.value)}
                      placeholder="e.g. Iqtdar, Naeem, Bushra, etc."
                      className="flex-1 p-2.5 text-xs text-slate-800 bg-white border border-gray-200 rounded-lg focus:outline-none focus:border-toyota-red"
                    />
                    <button
                      type="submit"
                      className="px-5 py-2.5 bg-toyota-red hover:bg-toyota-red-dark text-white font-bold text-xs rounded-lg transition-colors cursor-pointer"
                    >
                      Save Advisor
                    </button>
                    <button
                      type="button"
                      onClick={() => setIsAddingAdvisor(false)}
                      className="px-4 py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-xs rounded-lg transition-colors cursor-pointer"
                    >
                      Cancel
                    </button>
                  </div>
                </div>
              </form>
            )}

            {/* Advisors list grid */}
            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-4">
              {advisors.map((adv) => (
                <div key={adv.name} className="p-4 border border-slate-200/60 rounded-xl bg-slate-50/50 hover:bg-slate-50 transition-colors flex items-center justify-between">
                  <div className="flex items-center gap-2.5">
                    <div className="w-8 h-8 rounded-full bg-red-50 flex items-center justify-center text-toyota-red font-bold text-xs">
                      {adv.name.charAt(0).toUpperCase()}
                    </div>
                    <div>
                      <h4 className="text-xs font-bold text-slate-800">{adv.name}</h4>
                      <p className="text-[10px] text-slate-500 uppercase font-semibold">Advisor</p>
                    </div>
                  </div>
                  <button
                    onClick={() => handleDeleteAdvisor(adv.name)}
                    className="p-1.5 text-slate-400 hover:text-toyota-red hover:bg-slate-100 rounded transition-colors"
                    title="Remove Advisor"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
              {advisors.length === 0 && (
                <div className="col-span-full py-8 text-center text-slate-500 font-medium">
                  No registered advisors in system.
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}