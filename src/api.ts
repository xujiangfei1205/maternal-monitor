export type User = {
  id: string;
  phone?: string | null;
  email?: string | null;
  displayName?: string | null;
};

export type ExpenseCategory = {
  id: string;
  name: string;
  color: string;
};

export type Expense = {
  id: string;
  categoryId: string;
  categoryName: string;
  categoryColor: string;
  title: string;
  amount: number;
  expenseDate: string;
  note?: string | null;
};

export type GlucoseRecord = {
  id: string;
  recordDate: string;
  dayPeriod: string;
  mealType: string;
  value: number;
  note?: string | null;
};

async function request<T>(path: string, options: RequestInit = {}): Promise<T> {
  const baseUrl = import.meta.env.VITE_API_BASE_URL || '';
  const response = await fetch(`${baseUrl}${path}`, {
    credentials: 'include',
    headers: {
      'Content-Type': 'application/json',
      ...(options.headers || {})
    },
    ...options
  });

  const text = await response.text();
  const data = text ? JSON.parse(text) : null;

  if (!response.ok) {
    throw new Error(data?.error || '请求失败');
  }

  return data as T;
}

export const api = {
  me: () => request<{ user: User | null }>('/api/auth/me'),
  login: (payload: { account: string; password: string }) =>
    request<{ user: User }>('/api/auth/login', { method: 'POST', body: JSON.stringify(payload) }),
  resetPassword: (payload: { account: string; password: string }) =>
    request<{ user: User }>('/api/auth/reset-password', { method: 'POST', body: JSON.stringify(payload) }),
  changePassword: (payload: { password: string }) =>
    request<{ ok: true }>('/api/auth/password', { method: 'POST', body: JSON.stringify(payload) }),
  logout: () => request<{ ok: true }>('/api/auth/logout', { method: 'POST' }),

  categories: () => request<{ categories: ExpenseCategory[] }>('/api/expense-categories'),
  createCategory: (payload: { name: string; color: string }) =>
    request<{ category: ExpenseCategory }>('/api/expense-categories', {
      method: 'POST',
      body: JSON.stringify(payload)
    }),

  expenses: (query = '') => request<{ expenses: Expense[] }>(`/api/expenses${query}`),
  createExpense: (payload: {
    categoryId: string;
    title: string;
    amount: number;
    expenseDate: string;
    note?: string;
  }) => request<{ expense: Expense }>('/api/expenses', { method: 'POST', body: JSON.stringify(payload) }),
  deleteExpense: (id: string) => request<{ ok: true }>(`/api/expenses/${id}`, { method: 'DELETE' }),
  expenseStats: (query = '') =>
    request<{
      total: number;
      byCategory: Array<{ categoryId: string; name: string; color: string; total: number }>;
      byDate: Array<{ date: string; total: number }>;
    }>(`/api/expenses/stats${query}`),

  glucoseRecords: (query = '') => request<{ records: GlucoseRecord[] }>(`/api/glucose-records${query}`),
  createGlucose: (payload: {
    recordDate: string;
    dayPeriod: string;
    mealType: string;
    value: number;
    note?: string;
  }) => request<{ record: GlucoseRecord }>('/api/glucose-records', { method: 'POST', body: JSON.stringify(payload) }),
  deleteGlucose: (id: string) => request<{ ok: true }>(`/api/glucose-records/${id}`, { method: 'DELETE' }),
  glucoseStats: (query = '') =>
    request<{
      summary: Array<{ group: string; count: number; average: number; min: number; max: number }>;
      byDate: Array<{ date: string; average: number; count: number }>;
    }>(`/api/glucose-records/stats${query}`)
};
