import { useCallback, useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  LabelList,
  Legend,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import AlertMessage from "../components/AlertMessage";
import DateInput from "../components/DateInput";
import PageLoader from "../components/PageLoader";
import { getTaskDashboard } from "../services/crudApi";
import { getSessionUser } from "../services/sessionUser";
import "../styles/TaskDashboard.css";

const BUCKET_OPTIONS = [
  { key: "all", label: "All Tasks" },
  { key: "working", label: "Currently Working" },
  { key: "completed", label: "Done" },
  { key: "future", label: "Future / Upcoming" },
  { key: "hold", label: "On Hold" },
];

const TIMEFRAME_OPTIONS = [
  { key: "1d", label: "Past 1 Day", days: 1 },
  { key: "1w", label: "Past 1 Week", days: 7 },
  { key: "1m", label: "Past 1 Month", days: 30 },
  { key: "1y", label: "Past 1 Year", days: 365 },
  { key: "all", label: "All Time", days: null },
];

const PIE_COLORS = ["#0f766e", "#2563eb", "#f59e0b", "#ef4444", "#8b5cf6", "#64748b"];
const nonZeroLabel = (value) => (Number(value) > 0 ? value : "");

function getStatusBadgeClass(bucket) {
  if (bucket === "completed") return "task-dash-status-badge--completed";
  if (bucket === "working") return "task-dash-status-badge--working";
  if (bucket === "future") return "task-dash-status-badge--future";
  if (bucket === "hold") return "task-dash-status-badge--hold";
  return "task-dash-status-badge--other";
}

function TaskDashboardPage() {
  const navigate = useNavigate();
  const currentUser = useMemo(() => getSessionUser(), []);
  const roleName = String(currentUser?.role || "").trim().toLowerCase();
  const clientIsSuperAdmin = Boolean(currentUser?.is_superuser) || roleName === "super admin";

  const [selectedUserId, setSelectedUserId] = useState(() =>
    clientIsSuperAdmin ? "all" : String(currentUser?.id || "")
  );
  const [dashboard, setDashboard] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  // Interactive filters
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [bucketFilter, setBucketFilter] = useState("all");
  const [timeframeFilter, setTimeframeFilter] = useState("1m");
  const [activityFilter, setActivityFilter] = useState("");
  const [projectFilter, setProjectFilter] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [searchText, setSearchText] = useState("");

  const canViewAll = dashboard ? Boolean(dashboard.can_view_all) : clientIsSuperAdmin;

  const loadDashboard = useCallback(
    async (targetUserId, fromDate = "", toDate = "") => {
      setLoading(true);
      setError("");
      try {
        const data = await getTaskDashboard(targetUserId, fromDate, toDate);
        setDashboard(data);
        if (data?.selected_user_id) {
          setSelectedUserId(String(data.selected_user_id));
        }
      } catch (err) {
        setError(err?.message || "Failed to load task dashboard.");
      } finally {
        setLoading(false);
      }
    },
    []
  );

  useEffect(() => {
    loadDashboard(selectedUserId, dateFrom, dateTo);
  }, [dateFrom, dateTo, loadDashboard, selectedUserId]);

  const tasks = useMemo(() => (Array.isArray(dashboard?.tasks) ? dashboard.tasks : []), [dashboard]);
  const kpi = dashboard?.kpi || {};
  const charts = dashboard?.charts || {};
  const teamMembers = useMemo(
    () => (Array.isArray(dashboard?.team_members) ? dashboard.team_members : []),
    [dashboard]
  );

  const filterDropdownOptions = useMemo(() => {
    const activities = new Set();
    const projects = new Set();
    const statuses = new Set();
    for (const row of tasks) {
      if (row.activity) activities.add(row.activity);
      if (row.project_id_name) projects.add(row.project_id_name);
      if (row.task_status) statuses.add(row.task_status);
    }
    return {
      activities: [...activities].sort(),
      projects: [...projects].sort(),
      statuses: [...statuses].sort(),
    };
  }, [tasks]);

  const cutoffDateStr = useMemo(() => {
    const tf = TIMEFRAME_OPTIONS.find((item) => item.key === timeframeFilter);
    if (!tf || !tf.days) return "";
    const base = dashboard?.as_of_date ? new Date(`${dashboard.as_of_date}T00:00:00`) : new Date();
    base.setDate(base.getDate() - tf.days);
    return base.toISOString().slice(0, 10);
  }, [dashboard?.as_of_date, timeframeFilter]);

  const filteredTasks = useMemo(() => {
    const query = searchText.trim().toLowerCase();
    return tasks.filter((row) => {
      if (bucketFilter !== "all" && row.bucket !== bucketFilter) return false;
      if (
        (bucketFilter === "completed" || bucketFilter === "all")
        && row.bucket === "completed"
        && cutoffDateStr
      ) {
        if (!row.effective_done_date || row.effective_done_date < cutoffDateStr) return false;
      }
      if (activityFilter && row.activity !== activityFilter) return false;
      if (projectFilter && row.project_id_name !== projectFilter) return false;
      if (statusFilter && row.task_status !== statusFilter) return false;
      if (query) {
        const hay = `${row.project_id_name} ${row.activity} ${row.task_status} ${row.drawn_by} ${row.project_owner} ${row.remarks}`.toLowerCase();
        if (!hay.includes(query)) return false;
      }
      return true;
    });
  }, [activityFilter, bucketFilter, cutoffDateStr, projectFilter, searchText, statusFilter, tasks]);

  const resetFilters = useCallback(() => {
    setDateFrom("");
    setDateTo("");
    setBucketFilter("all");
    setTimeframeFilter("1m");
    setActivityFilter("");
    setProjectFilter("");
    setStatusFilter("");
    setSearchText("");
  }, []);

  const handleKpiClick = useCallback((nextBucket, nextTimeframe = null) => {
    setBucketFilter(nextBucket);
    if (nextTimeframe) {
      setTimeframeFilter(nextTimeframe);
    }
  }, []);

  const donePeriodsData = useMemo(() => charts.done_periods || [], [charts.done_periods]);
  const monthlyTrendData = useMemo(() => charts.monthly_trend || [], [charts.monthly_trend]);
  const statusBreakdownData = useMemo(() => charts.status_breakdown || [], [charts.status_breakdown]);
  const activityBreakdownData = useMemo(() => charts.activity_breakdown || [], [charts.activity_breakdown]);
  const teamLeaderboardData = useMemo(
    () => (charts.team_leaderboard || []).slice(0, 10),
    [charts.team_leaderboard]
  );

  return (
    <section className="module-page task-dash-page">
      {/* Header */}
      <div className="task-dash-header">
        <div className="task-dash-header__left">
          <div className="task-dash-header__title-row">
            <h1 className="task-dash-header__title">Team Task Dashboard</h1>
            <span className="task-dash-header__badge">Leave &amp; Holiday tasks excluded</span>
          </div>
          <p className="task-dash-header__sub">
            Track active work, completed output (1D / 1W / 1M / 1Y), and upcoming tasks across projects.
          </p>
        </div>

        <div className="task-dash-header__controls">
          <div className="task-dash-user-select-wrap">
            <label className="task-dash-user-select-label" htmlFor="task-dash-user-select">
              Team Member {canViewAll ? "(Super Admin)" : "(Locked to You)"}
            </label>
            <select
              id="task-dash-user-select"
              className="task-dash-user-select"
              value={selectedUserId}
              disabled={!canViewAll}
              onChange={(e) => setSelectedUserId(e.target.value)}
            >
              {canViewAll ? <option value="all">All Team Members</option> : null}
              {teamMembers.map((member) => (
                <option key={member.id} value={member.id}>
                  {member.username}
                </option>
              ))}
              {!teamMembers.length && currentUser?.username ? (
                <option value={String(currentUser.id || "")}>{currentUser.username}</option>
              ) : null}
            </select>
          </div>

          <button
            type="button"
            className="task-dash-btn task-dash-btn--ghost"
            onClick={() => loadDashboard(selectedUserId, dateFrom, dateTo)}
            disabled={loading}
          >
            ↻ Refresh
          </button>

          <button
            type="button"
            className="task-dash-btn task-dash-btn--primary"
            onClick={() => navigate("/task/list")}
          >
            Open Task List →
          </button>
        </div>
      </div>

      {error ? <AlertMessage type="danger" message={error} /> : null}
      {loading && !dashboard ? <PageLoader label="Loading Task Dashboard..." /> : null}

      {dashboard ? (
        <>
          {/* KPI Summary Cards */}
          <div className="task-dash-kpis">
            <button
              type="button"
              className={`task-dash-kpi ${bucketFilter === "working" ? "task-dash-kpi--active" : ""}`}
              onClick={() => handleKpiClick("working")}
            >
              <span className="task-dash-kpi__accent" style={{ background: "#2563eb" }} />
              <span className="task-dash-kpi__label">Currently Working</span>
              <span className="task-dash-kpi__value">{kpi.currently_working ?? 0}</span>
              <span className="task-dash-kpi__hint">WIP &amp; Waiting Approval</span>
            </button>

            <button
              type="button"
              className={`task-dash-kpi ${bucketFilter === "completed" && timeframeFilter === "1d" ? "task-dash-kpi--active" : ""}`}
              onClick={() => handleKpiClick("completed", "1d")}
            >
              <span className="task-dash-kpi__accent" style={{ background: "#10b981" }} />
              <span className="task-dash-kpi__label">Done (1 Day)</span>
              <span className="task-dash-kpi__value">{kpi.done_1d ?? 0}</span>
              <span className="task-dash-kpi__hint">Completed last 24h</span>
            </button>

            <button
              type="button"
              className={`task-dash-kpi ${bucketFilter === "completed" && timeframeFilter === "1w" ? "task-dash-kpi--active" : ""}`}
              onClick={() => handleKpiClick("completed", "1w")}
            >
              <span className="task-dash-kpi__accent" style={{ background: "#059669" }} />
              <span className="task-dash-kpi__label">Done (1 Week)</span>
              <span className="task-dash-kpi__value">{kpi.done_1w ?? 0}</span>
              <span className="task-dash-kpi__hint">Completed last 7 days</span>
            </button>

            <button
              type="button"
              className={`task-dash-kpi ${bucketFilter === "completed" && timeframeFilter === "1m" ? "task-dash-kpi--active" : ""}`}
              onClick={() => handleKpiClick("completed", "1m")}
            >
              <span className="task-dash-kpi__accent" style={{ background: "#0f766e" }} />
              <span className="task-dash-kpi__label">Done (1 Month)</span>
              <span className="task-dash-kpi__value">{kpi.done_1m ?? 0}</span>
              <span className="task-dash-kpi__hint">Completed last 30 days</span>
            </button>

            <button
              type="button"
              className={`task-dash-kpi ${bucketFilter === "completed" && timeframeFilter === "1y" ? "task-dash-kpi--active" : ""}`}
              onClick={() => handleKpiClick("completed", "1y")}
            >
              <span className="task-dash-kpi__accent" style={{ background: "#0d9488" }} />
              <span className="task-dash-kpi__label">Done (1 Year)</span>
              <span className="task-dash-kpi__value">{kpi.done_1y ?? 0}</span>
              <span className="task-dash-kpi__hint">Completed last 365 days</span>
            </button>

            <button
              type="button"
              className={`task-dash-kpi ${bucketFilter === "future" ? "task-dash-kpi--active" : ""}`}
              onClick={() => handleKpiClick("future")}
            >
              <span className="task-dash-kpi__accent" style={{ background: "#f59e0b" }} />
              <span className="task-dash-kpi__label">Future / Upcoming</span>
              <span className="task-dash-kpi__value">{kpi.future_tasks ?? 0}</span>
              <span className="task-dash-kpi__hint">Yet to start / scheduled</span>
            </button>

            <button
              type="button"
              className="task-dash-kpi"
              onClick={() => handleKpiClick("completed", "all")}
              title="70% Completion Rate + 30% On-Time Rate"
            >
              <span className="task-dash-kpi__accent" style={{ background: "#e08e5a" }} />
              <span className="task-dash-kpi__label">Productivity Index</span>
              <span className="task-dash-kpi__value">{kpi.productivity_index ?? 0}%</span>
              <span className="task-dash-kpi__hint">
                Comp: {kpi.completion_rate ?? 0}% • On-Time: {kpi.on_time_rate ?? 0}% ({kpi.completed_days ?? 0}d)
              </span>
            </button>
          </div>

          {/* Easy Filter Bar */}
          <div className="task-dash-filters">
            <div className="task-dash-filters__row">
              <div className="task-dash-pills">
                <span className="task-dash-pills__title">View:</span>
                {BUCKET_OPTIONS.map((opt) => (
                  <button
                    key={opt.key}
                    type="button"
                    className={`task-dash-pill ${bucketFilter === opt.key ? "task-dash-pill--active" : ""}`}
                    onClick={() => setBucketFilter(opt.key)}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>

              <div className="task-dash-pills">
                <span className="task-dash-pills__title">Done Window:</span>
                {TIMEFRAME_OPTIONS.map((opt) => (
                  <button
                    key={opt.key}
                    type="button"
                    className={`task-dash-pill task-dash-pill--amber ${timeframeFilter === opt.key ? "task-dash-pill--active" : ""}`}
                    onClick={() => setTimeframeFilter(opt.key)}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="task-dash-inputs">
              <div className="task-dash-field">
                <label htmlFor="dash-filter-date-from">From Date</label>
                <DateInput
                  id="dash-filter-date-from"
                  className=""
                  value={dateFrom}
                  onChange={(e) => {
                    setDateFrom(e.target.value);
                    if (e.target.value) setTimeframeFilter("all");
                  }}
                />
              </div>

              <div className="task-dash-field">
                <label htmlFor="dash-filter-date-to">To Date</label>
                <DateInput
                  id="dash-filter-date-to"
                  className=""
                  value={dateTo}
                  onChange={(e) => {
                    setDateTo(e.target.value);
                    if (e.target.value) setTimeframeFilter("all");
                  }}
                />
              </div>

              <div className="task-dash-field">
                <label htmlFor="dash-filter-activity">Activity</label>
                <select
                  id="dash-filter-activity"
                  value={activityFilter}
                  onChange={(e) => setActivityFilter(e.target.value)}
                >
                  <option value="">All Activities</option>
                  {filterDropdownOptions.activities.map((act) => (
                    <option key={act} value={act}>{act}</option>
                  ))}
                </select>
              </div>

              <div className="task-dash-field">
                <label htmlFor="dash-filter-project">Project</label>
                <select
                  id="dash-filter-project"
                  value={projectFilter}
                  onChange={(e) => setProjectFilter(e.target.value)}
                >
                  <option value="">All Projects</option>
                  {filterDropdownOptions.projects.map((proj) => (
                    <option key={proj} value={proj}>{proj}</option>
                  ))}
                </select>
              </div>

              <div className="task-dash-field">
                <label htmlFor="dash-filter-status">Status</label>
                <select
                  id="dash-filter-status"
                  value={statusFilter}
                  onChange={(e) => setStatusFilter(e.target.value)}
                >
                  <option value="">All Statuses</option>
                  {filterDropdownOptions.statuses.map((st) => (
                    <option key={st} value={st}>{st}</option>
                  ))}
                </select>
              </div>

              <div className="task-dash-field">
                <label htmlFor="dash-filter-search">Quick Search</label>
                <input
                  id="dash-filter-search"
                  type="text"
                  placeholder="Project, member, activity, remarks..."
                  value={searchText}
                  onChange={(e) => setSearchText(e.target.value)}
                />
              </div>

              <button type="button" className="task-dash-reset-btn" onClick={resetFilters}>
                Clear Filters
              </button>
            </div>
          </div>

          {/* Charts & Graphs */}
          <div className="task-dash-charts">
            <div className="task-dash-card">
              <div className="task-dash-card__head">
                <h2 className="task-dash-card__title">Completed Tasks by Timeframe</h2>
                <span className="task-dash-card__sub">1D / 1W / 1M / 1Y</span>
              </div>
              <div className="task-dash-chart-box">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={donePeriodsData} margin={{ top: 24, right: 16, left: 0, bottom: 8 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                    <XAxis dataKey="period" tick={{ fontSize: 12, fill: "#475569" }} />
                    <YAxis allowDecimals={false} tick={{ fontSize: 12, fill: "#475569" }} />
                    <Tooltip />
                    <Legend verticalAlign="top" align="right" height={30} />
                    <Bar dataKey="count" name="Completed Tasks" fill="#0f766e" radius={[6, 6, 0, 0]}>
                      <LabelList dataKey="count" position="top" fontSize={12} fontWeight={700} fill="#0f172a" />
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>

            <div className="task-dash-card">
              <div className="task-dash-card__head">
                <h2 className="task-dash-card__title">12-Month Delivery &amp; Workload Trend</h2>
                <span className="task-dash-card__sub">Completed vs Working vs Future</span>
              </div>
              <div className="task-dash-chart-box">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={monthlyTrendData} margin={{ top: 18, right: 16, left: 0, bottom: 8 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                    <XAxis dataKey="month" tick={{ fontSize: 11, fill: "#475569" }} />
                    <YAxis allowDecimals={false} tick={{ fontSize: 12, fill: "#475569" }} />
                    <Tooltip />
                    <Legend verticalAlign="top" align="right" height={34} />
                    <Area type="monotone" dataKey="completed" name="Completed" stroke="#0f766e" fill="#99f6e4" strokeWidth={2}>
                      <LabelList dataKey="completed" position="top" fontSize={10} fontWeight={600} fill="#0f766e" formatter={nonZeroLabel} />
                    </Area>
                    <Area type="monotone" dataKey="working" name="Working" stroke="#2563eb" fill="#bfdbfe" strokeWidth={2}>
                      <LabelList dataKey="working" position="top" fontSize={10} fontWeight={600} fill="#2563eb" formatter={nonZeroLabel} />
                    </Area>
                    <Area type="monotone" dataKey="future" name="Future" stroke="#f59e0b" fill="#fde68a" strokeWidth={2}>
                      <LabelList dataKey="future" position="top" fontSize={10} fontWeight={600} fill="#d97706" formatter={nonZeroLabel} />
                    </Area>
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            </div>

            <div className="task-dash-card">
              <div className="task-dash-card__head">
                <h2 className="task-dash-card__title">Status Distribution</h2>
                <span className="task-dash-card__sub">Total: {kpi.total_tasks ?? 0} tasks</span>
              </div>
              <div className="task-dash-chart-box">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Legend
                      verticalAlign="top"
                      align="center"
                      height={42}
                      formatter={(val, entry) => `${val} (${entry?.payload?.value ?? 0})`}
                    />
                    <Pie
                      data={statusBreakdownData}
                      dataKey="value"
                      nameKey="name"
                      cx="50%"
                      cy="55%"
                      innerRadius={52}
                      outerRadius={84}
                      paddingAngle={3}
                      minAngle={14}
                      label={({ value }) => (value > 0 ? String(value) : "")}
                      labelLine={true}
                    >
                      {statusBreakdownData.map((entry, idx) => (
                        <Cell key={entry.name} fill={PIE_COLORS[idx % PIE_COLORS.length]} />
                      ))}
                    </Pie>
                    <Tooltip />
                  </PieChart>
                </ResponsiveContainer>
              </div>
            </div>

            <div className="task-dash-card">
              <div className="task-dash-card__head">
                <h2 className="task-dash-card__title">
                  {selectedUserId === "all" && canViewAll
                    ? "Team Member Workload & Output"
                    : "Top Activities Breakdown"}
                </h2>
                <span className="task-dash-card__sub">
                  {selectedUserId === "all" && canViewAll
                    ? "Working, Done (1Y) & Future by Member"
                    : "Completed, Working & Future by Activity"}
                </span>
              </div>
              <div className="task-dash-chart-box">
                <ResponsiveContainer width="100%" height="100%">
                  {selectedUserId === "all" && canViewAll ? (
                    <BarChart data={teamLeaderboardData} margin={{ top: 18, right: 16, left: 0, bottom: 10 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                      <XAxis dataKey="username" height={60} tick={{ fontSize: 11, fill: "#475569" }} interval={0} angle={-22} textAnchor="end" />
                      <YAxis allowDecimals={false} tick={{ fontSize: 12, fill: "#475569" }} />
                      <Tooltip />
                      <Legend verticalAlign="top" align="right" height={34} />
                      <Bar dataKey="working" name="Working" fill="#2563eb" radius={[4, 4, 0, 0]}>
                        <LabelList dataKey="working" position="top" fontSize={10} fontWeight={600} fill="#1d4ed8" formatter={nonZeroLabel} />
                      </Bar>
                      <Bar dataKey="done_1y" name="Done (1Y)" fill="#0f766e" radius={[4, 4, 0, 0]}>
                        <LabelList dataKey="done_1y" position="top" fontSize={10} fontWeight={600} fill="#0f766e" formatter={nonZeroLabel} />
                      </Bar>
                      <Bar dataKey="future" name="Future" fill="#f59e0b" radius={[4, 4, 0, 0]}>
                        <LabelList dataKey="future" position="top" fontSize={10} fontWeight={600} fill="#d97706" formatter={nonZeroLabel} />
                      </Bar>
                    </BarChart>
                  ) : (
                    <BarChart data={activityBreakdownData} margin={{ top: 18, right: 16, left: 0, bottom: 10 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                      <XAxis dataKey="activity" height={68} tick={{ fontSize: 11, fill: "#475569" }} interval={0} angle={-22} textAnchor="end" />
                      <YAxis allowDecimals={false} tick={{ fontSize: 12, fill: "#475569" }} />
                      <Tooltip />
                      <Legend verticalAlign="top" align="right" height={34} />
                      <Bar dataKey="completed" name="Completed" fill="#0f766e" radius={[4, 4, 0, 0]}>
                        <LabelList dataKey="completed" position="top" fontSize={10} fontWeight={600} fill="#0f766e" formatter={nonZeroLabel} />
                      </Bar>
                      <Bar dataKey="working" name="Working" fill="#2563eb" radius={[4, 4, 0, 0]}>
                        <LabelList dataKey="working" position="top" fontSize={10} fontWeight={600} fill="#1d4ed8" formatter={nonZeroLabel} />
                      </Bar>
                      <Bar dataKey="future" name="Future" fill="#f59e0b" radius={[4, 4, 0, 0]}>
                        <LabelList dataKey="future" position="top" fontSize={10} fontWeight={600} fill="#d97706" formatter={nonZeroLabel} />
                      </Bar>
                    </BarChart>
                  )}
                </ResponsiveContainer>
              </div>
            </div>
          </div>

          {canViewAll && selectedUserId === "all" && teamLeaderboardData.length > 0 ? (
            <div className="task-dash-card">
              <div className="task-dash-card__head">
                <h2 className="task-dash-card__title">Team Productivity Index (%)</h2>
                <span className="task-dash-card__sub">Weighted score: 70% Completion Rate + 30% On-Time Delivery</span>
              </div>
              <div className="task-dash-chart-box">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={teamLeaderboardData} margin={{ top: 24, right: 16, left: 0, bottom: 10 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                    <XAxis dataKey="username" height={58} tick={{ fontSize: 11, fill: "#475569" }} interval={0} angle={-18} textAnchor="end" />
                    <YAxis domain={[0, 100]} tick={{ fontSize: 12, fill: "#475569" }} unit="%" />
                    <Tooltip formatter={(val) => `${val}%`} />
                    <Legend verticalAlign="top" align="right" height={30} />
                    <Bar dataKey="productivity_index" name="Productivity Index (%)" fill="#e08e5a" radius={[6, 6, 0, 0]}>
                      <LabelList dataKey="productivity_index" position="top" fontSize={11} fontWeight={700} fill="#9a5b25" formatter={(v) => `${v}%`} />
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>
          ) : null}

          {/* Detailed Filtered Tasks Table */}
          <div className="task-dash-card">
            <div className="task-dash-card__head">
              <h2 className="task-dash-card__title">
                Task Details ({filteredTasks.length} matching)
              </h2>
              <span className="task-dash-card__sub">
                Showing {BUCKET_OPTIONS.find((b) => b.key === bucketFilter)?.label || "All"}
                {bucketFilter === "completed" || bucketFilter === "all"
                  ? ` • Done window: ${TIMEFRAME_OPTIONS.find((t) => t.key === timeframeFilter)?.label || "All Time"}`
                  : ""}
              </span>
            </div>

            <div className="task-dash-table-wrap">
              <table className="users-table">
                <thead>
                  <tr>
                    <th>Project ID &amp; Name</th>
                    <th>Activity</th>
                    <th>Team Member</th>
                    <th>Status</th>
                    <th>Start Date</th>
                    <th>End Date</th>
                    <th>Approved Date</th>
                    <th>Days</th>
                    <th>Rev</th>
                    <th>Remarks</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredTasks.length === 0 ? (
                    <tr>
                      <td colSpan={10} className="task-dash-empty">
                        No non-leave tasks match the current filters.
                      </td>
                    </tr>
                  ) : (
                    filteredTasks.slice(0, 200).map((row) => (
                      <tr key={row.id}>
                        <td>{row.project_id_name}</td>
                        <td>{row.activity}</td>
                        <td>{row.drawn_by}</td>
                        <td>
                          <span className={`task-dash-status-badge ${getStatusBadgeClass(row.bucket)}`}>
                            {row.task_status}
                          </span>
                        </td>
                        <td>{row.start_date || "-"}</td>
                        <td>{row.end_date || "-"}</td>
                        <td>{row.approved_date || "-"}</td>
                        <td>{row.no_of_days}</td>
                        <td>{row.revision || "-"}</td>
                        <td>{row.remarks || "-"}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </>
      ) : null}
    </section>
  );
}

export default TaskDashboardPage;
