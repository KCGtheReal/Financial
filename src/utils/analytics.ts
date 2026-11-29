import { Account, Budget, Category, Transaction } from '@contracts/api';

export interface CategoryBreakdownItem {
  categoryId: string;
  name: string;
  icon: string;
  color: string;
  amount: number;      // Integer minor units
  percentage: number;  // Rounded integer 0..100
}

export interface MonthlyTrendPoint {
  month: string;       // YYYY-MM
  shortLabel: string;
  income: number;      // Integer minor units
  expense: number;     // Integer minor units
  net: number;         // Integer minor units
}

export interface CashFlowSummary {
  totalIncome: number;
  totalExpense: number;
  netCashFlow: number;
  savingsRate: number; // Integer % (-999..100)
  transactionCount: number;
  categoryBreakdown: CategoryBreakdownItem[];
  monthlyTrend: MonthlyTrendPoint[];
}

export interface BudgetProgressItem {
  budget: Budget;
  categoryName: string;
  categoryIcon: string;
  categoryColor: string;
  spent: number;       // Integer minor units
  remaining: number;   // Integer minor units (negative if over)
  percentUsed: number; // Integer % (>= 0)
  status: 'ok' | 'warning' | 'over';
}

export interface BudgetOverview {
  items: BudgetProgressItem[];
  totalBudgeted: number;
  totalSpent: number;
  overallPercent: number;
}

const EN_SHORT_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const KM_SHORT_MONTHS = ['មករា', 'កុម្ភៈ', 'មីនា', 'មេសា', 'ឧសភា', 'មិថុនា', 'កក្កដា', 'សីហា', 'កញ្ញា', 'តុលា', 'វិច្ឆិកា', 'ធ្នូ'];

export function getCurrentMonthKey(refDate: Date = new Date()): string {
  const y = refDate.getFullYear();
  const m = String(refDate.getMonth() + 1).padStart(2, '0');
  return `${y}-${m}`;
}

export function shiftMonth(monthKey: string, deltaMonths: number): string {
  const [yStr, mStr] = monthKey.split('-');
  const y = Number(yStr) || new Date().getFullYear();
  const m = (Number(mStr) || 1) - 1;
  const d = new Date(Date.UTC(y, m + deltaMonths, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
}

export function formatMonthLabel(monthKey: string, language: 'en' | 'km', short = false): string {
  if (monthKey === 'recurring') {
    return language === 'km' ? 'រៀងរាល់ខែ' : 'Monthly (Recurring)';
  }
  const [yStr, mStr] = monthKey.split('-');
  const idx = Math.max(0, Math.min(11, (Number(mStr) || 1) - 1));
  const mName = language === 'km' ? KM_SHORT_MONTHS[idx] : EN_SHORT_MONTHS[idx];
  return short ? mName : `${mName} ${yStr}`;
}

export function getRecentMonths(endMonth: string, count: number): string[] {
  const result: string[] = [];
  for (let i = count - 1; i >= 0; i--) {
    result.push(shiftMonth(endMonth, -i));
  }
  return result;
}

function resolveTopCategoryId(
  categoryId: string | undefined,
  categoryMap: Map<string, Category>
): string {
  if (!categoryId) return 'uncategorized';
  const cat = categoryMap.get(categoryId);
  if (!cat) return categoryId;
  return cat.parentId || cat.id;
}

/**
 * Computes pure integer-unit cash-flow analytics across the selected months and currency.
 * Transfers are excluded from both income and expenses; split transactions distribute accurately.
 */
export function computeCashFlowSummary(
  transactions: Transaction[],
  accounts: Account[],
  categories: Category[],
  options: { months: string[]; trendMonths?: string[]; currency: string },
  language: 'en' | 'km' = 'en'
): CashFlowSummary {
  const accountCurrencyMap = new Map(accounts.map((a) => [a.id, a.currency]));
  const categoryMap = new Map(categories.map((c) => [c.id, c]));
  const selectedMonthSet = new Set(options.months);
  const trendList = options.trendMonths || options.months;
  const trendMap = new Map<string, { income: number; expense: number }>();

  for (const m of trendList) {
    trendMap.set(m, { income: 0, expense: 0 });
  }

  let totalIncome = 0;
  let totalExpense = 0;
  let transactionCount = 0;
  const catTotals = new Map<string, number>();

  for (const tx of transactions) {
    if (tx.type === 'transfer') continue;
    const txCurrency = accountCurrencyMap.get(tx.accountId);
    if (txCurrency !== options.currency) continue;

    const txMonth = tx.date?.slice(0, 7) || '';
    const trendEntry = trendMap.get(txMonth);
    if (trendEntry) {
      if (tx.type === 'income') trendEntry.income += tx.amount;
      else if (tx.type === 'expense') trendEntry.expense += tx.amount;
    }

    if (!selectedMonthSet.has(txMonth)) continue;
    transactionCount += 1;

    if (tx.type === 'income') {
      totalIncome += tx.amount;
    } else if (tx.type === 'expense') {
      totalExpense += tx.amount;

      if (tx.splits && tx.splits.length > 0) {
        for (const split of tx.splits) {
          const topCatId = resolveTopCategoryId(split.categoryId, categoryMap);
          catTotals.set(topCatId, (catTotals.get(topCatId) || 0) + split.amount);
        }
      } else {
        const topCatId = resolveTopCategoryId(tx.categoryId, categoryMap);
        catTotals.set(topCatId, (catTotals.get(topCatId) || 0) + tx.amount);
      }
    }
  }

  const netCashFlow = totalIncome - totalExpense;
  const savingsRate =
    totalIncome > 0 ? Math.round(((totalIncome - totalExpense) / totalIncome) * 100) : 0;

  const categoryBreakdown: CategoryBreakdownItem[] = Array.from(catTotals.entries())
    .filter(([, amt]) => amt > 0)
    .sort((a, b) => b[1] - a[1])
    .map(([catId, amount]) => {
      const cat = categoryMap.get(catId);
      return {
        categoryId: catId,
        name: cat?.name || (language === 'km' ? 'ផ្សេងៗ' : 'Uncategorized'),
        icon: cat?.icon || 'Tag',
        color: cat?.color || '#71717A',
        amount,
        percentage: totalExpense > 0 ? Math.round((amount / totalExpense) * 100) : 0,
      };
    });

  const monthlyTrend: MonthlyTrendPoint[] = trendList.map((m) => {
    const val = trendMap.get(m) || { income: 0, expense: 0 };
    return {
      month: m,
      shortLabel: formatMonthLabel(m, language, true),
      income: val.income,
      expense: val.expense,
      net: val.income - val.expense,
    };
  });

  return {
    totalIncome,
    totalExpense,
    netCashFlow,
    savingsRate,
    transactionCount,
    categoryBreakdown,
    monthlyTrend,
  };
}

/**
 * Computes active monthly budget utilization for a specific month + currency.
 * Month-specific budgets ('YYYY-MM') override 'recurring' budgets for the same category.
 */
export function computeBudgetProgress(
  budgets: Budget[],
  transactions: Transaction[],
  accounts: Account[],
  categories: Category[],
  options: { month: string; currency: string }
): BudgetOverview {
  const categoryMap = new Map(categories.map((c) => [c.id, c]));

  // Resolve effective budget per category (specific YYYY-MM overrides recurring)
  const resolvedBudgets = new Map<string, Budget>();
  for (const b of budgets) {
    if (b.currency !== options.currency || b.amount <= 0) continue;
    if (b.month !== options.month && b.month !== 'recurring') continue;

    const existing = resolvedBudgets.get(b.categoryId);
    if (!existing || b.month === options.month) {
      resolvedBudgets.set(b.categoryId, b);
    }
  }

  // Compute monthly spending per category (matching both parent and subcategories)
  const { categoryBreakdown } = computeCashFlowSummary(transactions, accounts, categories, {
    months: [options.month],
    currency: options.currency,
  });

  // Also allow direct subcategory spending lookup if a budget targets a subcategory
  const accountCurrencyMap = new Map(accounts.map((a) => [a.id, a.currency]));
  const directCatTotals = new Map<string, number>();
  for (const tx of transactions) {
    if (tx.type !== 'expense') continue;
    if (accountCurrencyMap.get(tx.accountId) !== options.currency) continue;
    if (tx.date?.slice(0, 7) !== options.month) continue;

    if (tx.splits && tx.splits.length > 0) {
      for (const s of tx.splits) {
        if (s.subcategoryId) {
          directCatTotals.set(s.subcategoryId, (directCatTotals.get(s.subcategoryId) || 0) + s.amount);
        }
        directCatTotals.set(s.categoryId, (directCatTotals.get(s.categoryId) || 0) + s.amount);
      }
    } else {
      if (tx.subcategoryId) {
        directCatTotals.set(tx.subcategoryId, (directCatTotals.get(tx.subcategoryId) || 0) + tx.amount);
      }
      if (tx.categoryId) {
        directCatTotals.set(tx.categoryId, (directCatTotals.get(tx.categoryId) || 0) + tx.amount);
      }
    }
  }

  const parentBreakdownMap = new Map(categoryBreakdown.map((c) => [c.categoryId, c.amount]));

  let totalBudgeted = 0;
  let totalSpent = 0;

  const items: BudgetProgressItem[] = Array.from(resolvedBudgets.values())
    .map((budget) => {
      const cat = categoryMap.get(budget.categoryId);
      const spent =
        cat?.parentId
          ? (directCatTotals.get(budget.categoryId) || 0)
          : (parentBreakdownMap.get(budget.categoryId) ?? directCatTotals.get(budget.categoryId) ?? 0);
      const remaining = budget.amount - spent;
      const percentUsed = budget.amount > 0 ? Math.round((spent / budget.amount) * 100) : 0;
      const status: 'ok' | 'warning' | 'over' =
        percentUsed >= 100 ? 'over' : percentUsed >= 80 ? 'warning' : 'ok';

      totalBudgeted += budget.amount;
      totalSpent += spent;

      return {
        budget,
        categoryName: cat?.name || 'Category',
        categoryIcon: cat?.icon || 'Tag',
        categoryColor: cat?.color || '#71717A',
        spent,
        remaining,
        percentUsed,
        status,
      };
    })
    .sort((a, b) => b.percentUsed - a.percentUsed || b.spent - a.spent);

  const overallPercent = totalBudgeted > 0 ? Math.round((totalSpent / totalBudgeted) * 100) : 0;

  return {
    items,
    totalBudgeted,
    totalSpent,
    overallPercent,
  };
}
