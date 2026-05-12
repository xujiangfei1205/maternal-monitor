import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  CalendarDays,
  ChartNoAxesCombined,
  CircleDollarSign,
  LogOut,
  Plus,
  ReceiptText,
  Settings,
  Trash2,
  UserRound
} from 'lucide-react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis
} from 'recharts';
import { api, Expense, ExpenseCategory, GlucoseRecord, User } from './api';

type View = 'dashboard' | 'expenses' | 'glucose' | 'settings';
type RangePreset = 'today' | 'week' | 'month' | 'custom';

const mealLabels: Record<string, string> = {
  fasting: '空腹',
  after_meal_1h: '餐后一小时',
  after_meal_2h: '餐后两小时',
  after_meal_3h: '餐后三小时'
};

const periodLabels: Record<string, string> = {
  morning: '上午',
  noon: '中午',
  evening: '晚上',
  bedtime: '睡前'
};

const today = new Date().toISOString().slice(0, 10);

export function App() {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    api
      .me()
      .then((result) => setUser(result.user))
      .finally(() => setLoading(false));
  }, []);

  if (loading) {
    return <div className="boot">正在载入</div>;
  }

  if (!user) {
    return <AuthScreen onAuthed={setUser} />;
  }

  return <Shell user={user} onLogout={() => setUser(null)} />;
}

function AuthScreen({ onAuthed }: { onAuthed: (user: User) => void }) {
  const [account, setAccount] = useState('');
  const [password, setPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [showReset, setShowReset] = useState(false);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      const result = await api.login({ account, password });
      onAuthed(result.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : '操作失败');
      setShowReset(true);
    } finally {
      setBusy(false);
    }
  }

  async function resetPassword(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      const result = await api.resetPassword({ account, password: newPassword });
      onAuthed(result.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : '修改失败');
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="auth-page">
      <section className="auth-panel">
        <div className="brand-mark">
          <Activity size={30} />
        </div>
        <p className="eyebrow">孕期记录</p>
        <h1>继续今天的记录</h1>
        <form onSubmit={submit} className="form-stack">
          <label>
            手机号或邮箱
            <input value={account} onChange={(event) => setAccount(event.target.value)} placeholder="13800138000 / name@example.com" />
          </label>
          <label>
            密码
            <input type="password" value={password} onChange={(event) => setPassword(event.target.value)} placeholder="至少 8 位" />
          </label>
          {error && <div className="error">{error}</div>}
          <button className="primary-button" disabled={busy}>
            {busy ? '处理中' : '登录'}
          </button>
        </form>
        {showReset && (
          <form className="reset-box" onSubmit={resetPassword}>
            <strong>登录失败，可以直接修改密码</strong>
            <input
              type="password"
              value={newPassword}
              onChange={(event) => setNewPassword(event.target.value)}
              placeholder="输入新密码，至少 8 位"
            />
            <button className="secondary-button" disabled={busy}>
              修改密码并登录
            </button>
          </form>
        )}
      </section>
    </main>
  );
}

function Shell({ user, onLogout }: { user: User; onLogout: () => void }) {
  const [view, setView] = useState<View>('dashboard');

  async function logout() {
    await api.logout();
    onLogout();
  }

  return (
    <div className="app-shell">
      <aside className="side">
        <div className="side-title">
          <Activity />
          <span>孕期记录</span>
        </div>
        <nav>
          <NavButton icon={<ChartNoAxesCombined />} active={view === 'dashboard'} onClick={() => setView('dashboard')} label="总览" />
          <NavButton icon={<ReceiptText />} active={view === 'expenses'} onClick={() => setView('expenses')} label="费用" />
          <NavButton icon={<Activity />} active={view === 'glucose'} onClick={() => setView('glucose')} label="血糖" />
          <NavButton icon={<Settings />} active={view === 'settings'} onClick={() => setView('settings')} label="设置" />
        </nav>
      </aside>
      <main className="workspace">
        <header className="topbar">
          <div>
            <p className="eyebrow">Today</p>
            <h2>{viewTitle(view)}</h2>
          </div>
          <div className="user-chip">
            <UserRound size={18} />
            <span>{user.displayName || user.phone || user.email}</span>
            <button className="icon-button" onClick={logout} title="退出登录">
              <LogOut size={17} />
            </button>
          </div>
        </header>
        {view === 'dashboard' && <Dashboard />}
        {view === 'expenses' && <Expenses />}
        {view === 'glucose' && <Glucose />}
        {view === 'settings' && <SettingsPage user={user} />}
      </main>
    </div>
  );
}

function NavButton({
  icon,
  active,
  onClick,
  label
}: {
  icon: React.ReactNode;
  active: boolean;
  onClick: () => void;
  label: string;
}) {
  return (
    <button className={`nav-button ${active ? 'active' : ''}`} onClick={onClick}>
      {icon}
      <span>{label}</span>
    </button>
  );
}

function viewTitle(view: View) {
  return {
    dashboard: '总览',
    expenses: '费用统计',
    glucose: '血糖记录',
    settings: '设置'
  }[view];
}

function Dashboard() {
  const [expenseStats, setExpenseStats] = useState({ total: 0, byDate: [] as Array<{ date: string; total: number }> });
  const [glucoseStats, setGlucoseStats] = useState({ summary: [] as Array<{ group: string; average: number; count: number }> });
  const [records, setRecords] = useState<GlucoseRecord[]>([]);

  useEffect(() => {
    Promise.all([api.expenseStats(), api.glucoseStats('?preset=week'), api.glucoseRecords('?preset=today')]).then(
      ([expense, glucose, glucoseRecords]) => {
        setExpenseStats(expense);
        setGlucoseStats(glucose);
        setRecords(glucoseRecords.records);
      }
    );
  }, []);

  const fasting = glucoseStats.summary.find((item) => item.group === 'fasting');

  return (
    <section className="grid two">
      <MetricCard title="孕期累计费用" value={money(expenseStats.total)} icon={<CircleDollarSign />} tone="rust" />
      <MetricCard title="本周空腹均值" value={fasting ? `${fasting.average} mmol/L` : '暂无'} icon={<Activity />} tone="green" />
      <section className="panel wide">
        <PanelTitle icon={<CalendarDays />} title="费用趋势" />
        <ChartBox>
          <ResponsiveContainer minWidth={1} minHeight={1}>
            <AreaChart data={expenseStats.byDate}>
              <defs>
                <linearGradient id="expenseFill" x1="0" x2="0" y1="0" y2="1">
                  <stop offset="0%" stopColor="#D95D39" stopOpacity={0.45} />
                  <stop offset="100%" stopColor="#D95D39" stopOpacity={0.02} />
                </linearGradient>
              </defs>
              <CartesianGrid strokeDasharray="3 3" vertical={false} />
              <XAxis dataKey="date" tick={{ fontSize: 12 }} />
              <YAxis tick={{ fontSize: 12 }} />
              <Tooltip />
              <Area dataKey="total" stroke="#D95D39" fill="url(#expenseFill)" strokeWidth={2} />
            </AreaChart>
          </ResponsiveContainer>
        </ChartBox>
      </section>
      <section className="panel">
        <PanelTitle icon={<Activity />} title="今日血糖" />
        <div className="timeline">
          {records.length === 0 && <p className="muted">今天还没有记录。</p>}
          {records.map((record) => (
            <div className="timeline-row" key={record.id}>
              <span>{periodLabels[record.dayPeriod]}</span>
              <strong>{record.value}</strong>
              <small>{mealLabels[record.mealType]}</small>
            </div>
          ))}
        </div>
      </section>
    </section>
  );
}

function Expenses() {
  const [categories, setCategories] = useState<ExpenseCategory[]>([]);
  const [expenses, setExpenses] = useState<Expense[]>([]);
  const [stats, setStats] = useState({ total: 0, byCategory: [] as Array<{ name: string; color: string; total: number }> });
  const [range, setRange] = useState<RangePreset>('month');
  const [start, setStart] = useState(today);
  const [end, setEnd] = useState(today);
  const [form, setForm] = useState({ title: '', amount: '', expenseDate: today, categoryId: '', note: '' });
  const query = useMemo(() => rangeQuery(range, start, end), [range, start, end]);

  useEffect(() => {
    api.categories().then(({ categories }) => {
      setCategories(categories);
      setForm((current) => ({ ...current, categoryId: current.categoryId || categories[0]?.id || '' }));
    });
  }, []);

  useEffect(() => {
    refresh();
  }, [query]);

  function refresh() {
    Promise.all([api.expenses(query), api.expenseStats(query)]).then(([list, stat]) => {
      setExpenses(list.expenses);
      setStats(stat);
    });
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    await api.createExpense({
      categoryId: form.categoryId,
      title: form.title,
      amount: Number(form.amount),
      expenseDate: form.expenseDate,
      note: form.note
    });
    setForm((current) => ({ ...current, title: '', amount: '', note: '' }));
    refresh();
  }

  async function remove(id: string) {
    await api.deleteExpense(id);
    refresh();
  }

  return (
    <section className="grid two">
      <section className="panel">
        <PanelTitle icon={<Plus />} title="新增费用" />
        <form className="form-stack compact" onSubmit={submit}>
          <input value={form.title} onChange={(event) => setForm({ ...form, title: event.target.value })} placeholder="项目，如产检、待产包" />
          <input value={form.amount} onChange={(event) => setForm({ ...form, amount: event.target.value })} type="number" min="0" step="0.01" placeholder="金额" />
          <select value={form.categoryId} onChange={(event) => setForm({ ...form, categoryId: event.target.value })}>
            {categories.map((category) => (
              <option value={category.id} key={category.id}>
                {category.name}
              </option>
            ))}
          </select>
          <input value={form.expenseDate} onChange={(event) => setForm({ ...form, expenseDate: event.target.value })} type="date" />
          <input value={form.note} onChange={(event) => setForm({ ...form, note: event.target.value })} placeholder="备注" />
          <button className="primary-button">保存费用</button>
        </form>
      </section>
      <section className="panel">
        <PanelTitle icon={<ChartNoAxesCombined />} title="分类占比" />
        <div className="total-line">{money(stats.total)}</div>
        <ChartBox small>
          <ResponsiveContainer minWidth={1} minHeight={1}>
            <PieChart>
              <Pie data={stats.byCategory} dataKey="total" nameKey="name" innerRadius={52} outerRadius={86}>
                {stats.byCategory.map((entry) => (
                  <Cell key={entry.name} fill={entry.color} />
                ))}
              </Pie>
              <Tooltip formatter={(value) => money(Number(value))} />
            </PieChart>
          </ResponsiveContainer>
        </ChartBox>
      </section>
      <section className="panel wide">
        <RangeBar range={range} setRange={setRange} start={start} setStart={setStart} end={end} setEnd={setEnd} />
        <div className="record-list">
          {expenses.map((expense) => (
            <article className="record-row" key={expense.id}>
              <span className="dot" style={{ background: expense.categoryColor }} />
              <div>
                <strong>{expense.title}</strong>
                <small>
                  {expense.expenseDate} · {expense.categoryName}
                </small>
              </div>
              <b>{money(expense.amount)}</b>
              <button className="icon-button" onClick={() => remove(expense.id)} title="删除">
                <Trash2 size={16} />
              </button>
            </article>
          ))}
        </div>
      </section>
    </section>
  );
}

function Glucose() {
  const [records, setRecords] = useState<GlucoseRecord[]>([]);
  const [stats, setStats] = useState({
    summary: [] as Array<{ group: string; count: number; average: number; min: number; max: number }>,
    byDate: [] as Array<{ date: string; average: number }>
  });
  const [range, setRange] = useState<RangePreset>('week');
  const [start, setStart] = useState(today);
  const [end, setEnd] = useState(today);
  const [groupBy, setGroupBy] = useState<'meal' | 'period'>('meal');
  const [form, setForm] = useState({ recordDate: today, dayPeriod: 'morning', mealType: 'fasting', value: '', note: '' });
  const query = useMemo(() => `${rangeQuery(range, start, end)}${rangeQuery(range, start, end) ? '&' : '?'}groupBy=${groupBy}`, [range, start, end, groupBy]);

  useEffect(() => {
    refresh();
  }, [query]);

  function refresh() {
    Promise.all([api.glucoseRecords(rangeQuery(range, start, end)), api.glucoseStats(query)]).then(([list, stat]) => {
      setRecords(list.records);
      setStats(stat);
    });
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    await api.createGlucose({
      recordDate: form.recordDate,
      dayPeriod: form.dayPeriod,
      mealType: form.mealType,
      value: Number(form.value),
      note: form.note
    });
    setForm((current) => ({ ...current, value: '', note: '' }));
    refresh();
  }

  async function remove(id: string) {
    await api.deleteGlucose(id);
    refresh();
  }

  return (
    <section className="grid two">
      <section className="panel">
        <PanelTitle icon={<Plus />} title="新增血糖" />
        <form className="form-stack compact" onSubmit={submit}>
          <input value={form.recordDate} onChange={(event) => setForm({ ...form, recordDate: event.target.value })} type="date" />
          <select value={form.dayPeriod} onChange={(event) => setForm({ ...form, dayPeriod: event.target.value })}>
            {Object.entries(periodLabels).map(([value, label]) => (
              <option value={value} key={value}>
                {label}
              </option>
            ))}
          </select>
          <select value={form.mealType} onChange={(event) => setForm({ ...form, mealType: event.target.value })}>
            {Object.entries(mealLabels).map(([value, label]) => (
              <option value={value} key={value}>
                {label}
              </option>
            ))}
          </select>
          <input value={form.value} onChange={(event) => setForm({ ...form, value: event.target.value })} type="number" min="0" step="0.1" placeholder="mmol/L" />
          <input value={form.note} onChange={(event) => setForm({ ...form, note: event.target.value })} placeholder="备注" />
          <button className="primary-button">保存血糖</button>
        </form>
      </section>
      <section className="panel">
        <div className="split-title">
          <PanelTitle icon={<ChartNoAxesCombined />} title="统计分析" />
          <select value={groupBy} onChange={(event) => setGroupBy(event.target.value as 'meal' | 'period')}>
            <option value="meal">按类型</option>
            <option value="period">按时段</option>
          </select>
        </div>
        <div className="stat-table">
          {stats.summary.map((item) => (
            <div className="stat-row" key={item.group}>
              <span>{groupBy === 'meal' ? mealLabels[item.group] : periodLabels[item.group]}</span>
              <strong>{item.average}</strong>
              <small>
                {item.min} - {item.max} · {item.count} 次
              </small>
            </div>
          ))}
        </div>
      </section>
      <section className="panel wide">
        <RangeBar range={range} setRange={setRange} start={start} setStart={setStart} end={end} setEnd={setEnd} />
        <ChartBox>
          <ResponsiveContainer minWidth={1} minHeight={1}>
            <BarChart data={stats.byDate}>
              <CartesianGrid strokeDasharray="3 3" vertical={false} />
              <XAxis dataKey="date" tick={{ fontSize: 12 }} />
              <YAxis tick={{ fontSize: 12 }} domain={['dataMin - 1', 'dataMax + 1']} />
              <Tooltip />
              <Bar dataKey="average" fill="#2F8F6B" radius={[6, 6, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </ChartBox>
        <div className="record-list">
          {records.map((record) => (
            <article className="record-row" key={record.id}>
              <span className="pill">{periodLabels[record.dayPeriod]}</span>
              <div>
                <strong>{record.value} mmol/L</strong>
                <small>
                  {record.recordDate} · {mealLabels[record.mealType]}
                </small>
              </div>
              <button className="icon-button" onClick={() => remove(record.id)} title="删除">
                <Trash2 size={16} />
              </button>
            </article>
          ))}
        </div>
      </section>
    </section>
  );
}

function SettingsPage({ user }: { user: User }) {
  const [password, setPassword] = useState('');
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setMessage('');
    setError('');
    try {
      await api.changePassword({ password });
      setPassword('');
      setMessage('密码已修改');
    } catch (err) {
      setError(err instanceof Error ? err.message : '修改失败');
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="settings-layout">
      <section className="panel settings-panel">
        <PanelTitle icon={<Settings />} title="账号信息" />
        <div className="settings-list">
          <div>
            <span>账号</span>
            <strong>{user.phone || user.email}</strong>
          </div>
          <div>
            <span>昵称</span>
            <strong>{user.displayName || '未设置'}</strong>
          </div>
          <div>
            <span>数据</span>
            <strong>存储在 Cloudflare D1</strong>
          </div>
        </div>
      </section>
      <section className="panel settings-panel">
        <PanelTitle icon={<Settings />} title="修改密码" />
        <form className="form-stack compact" onSubmit={submit}>
          <input
            type="password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            placeholder="输入新密码，至少 8 位"
          />
          {message && <div className="success">{message}</div>}
          {error && <div className="error">{error}</div>}
          <button className="primary-button" disabled={busy}>
            {busy ? '处理中' : '保存新密码'}
          </button>
        </form>
      </section>
    </section>
  );
}

function RangeBar({
  range,
  setRange,
  start,
  setStart,
  end,
  setEnd
}: {
  range: RangePreset;
  setRange: (range: RangePreset) => void;
  start: string;
  setStart: (value: string) => void;
  end: string;
  setEnd: (value: string) => void;
}) {
  return (
    <div className="range-bar">
      <div className="segment">
        {(['today', 'week', 'month', 'custom'] as RangePreset[]).map((item) => (
          <button key={item} className={range === item ? 'active' : ''} onClick={() => setRange(item)}>
            {{ today: '当天', week: '本周', month: '本月', custom: '框选' }[item]}
          </button>
        ))}
      </div>
      {range === 'custom' && (
        <div className="date-pair">
          <input type="date" value={start} onChange={(event) => setStart(event.target.value)} />
          <input type="date" value={end} onChange={(event) => setEnd(event.target.value)} />
        </div>
      )}
    </div>
  );
}

function MetricCard({ title, value, icon, tone }: { title: string; value: string; icon: React.ReactNode; tone: string }) {
  return (
    <section className={`metric-card ${tone}`}>
      <div>{icon}</div>
      <span>{title}</span>
      <strong>{value}</strong>
    </section>
  );
}

function PanelTitle({ icon, title }: { icon: React.ReactNode; title: string }) {
  return (
    <div className="panel-title">
      {icon}
      <h3>{title}</h3>
    </div>
  );
}

function ChartBox({ children, small = false }: { children: React.ReactNode; small?: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    const update = () => {
      const rect = element.getBoundingClientRect();
      setReady(rect.width > 0 && rect.height > 0);
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  return (
    <div ref={ref} className={`chart-box ${small ? 'small' : ''}`}>
      {ready ? children : null}
    </div>
  );
}

function money(value: number) {
  return new Intl.NumberFormat('zh-CN', { style: 'currency', currency: 'CNY' }).format(value || 0);
}

function rangeQuery(range: RangePreset, start: string, end: string) {
  if (range === 'custom') return `?start=${start}&end=${end}`;
  return `?preset=${range}`;
}
