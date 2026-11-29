import React, { useState, useMemo, useEffect } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../../db/db';
import { useAppStore } from '../../store/useAppStore';
import { Budget } from '@contracts/api';
import { formatMoney } from '../../utils/money';
import {
  getCurrentMonthKey,
  shiftMonth,
  formatMonthLabel,
  getRecentMonths,
  computeCashFlowSummary,
  computeBudgetProgress,
} from '../../utils/analytics';
import { Icon } from '../common/Icon';
import { BudgetModal } from './BudgetModal';
import { t } from '../../i18n';
import {
  ChevronLeft,
  ChevronRight,
  TrendingUp,
  TrendingDown,
  Wallet,
  Target,
  Plus,
  Repeat,
  FolderTree,
  ArrowUpRight,
  Sparkles,
} from 'lucide-react';

export const AnalyticsView: React.FC = () => {
  const { isPrivacyMode, language, setActiveTab, setFilter } = useAppStore();

  const rawTransactions = useLiveQuery(() => db.transactions.toArray());
  const rawAccounts = useLiveQuery(() => db.accounts.toArray());
  const rawCategories = useLiveQuery(() => db.categories.orderBy('order').toArray());
  const rawBudgets = useLiveQuery(() => db.budgets.toArray());

  const transactions = useMemo(() => rawTransactions || [], [rawTransactions]);
  const accounts = useMemo(() => rawAccounts || [], [rawAccounts]);
  const categories = useMemo(() => rawCategories || [], [rawCategories]);
  const budgets = useMemo(() => rawBudgets || [], [rawBudgets]);

  const [selectedMonth, setSelectedMonth] = useState<string>(() => getCurrentMonthKey());
  const [periodCount, setPeriodCount] = useState<1 | 3 | 6>(1);
  const [selectedCurrency, setSelectedCurrency] = useState<string>('USD');

  const [isBudgetModalOpen, setIsBudgetModalOpen] = useState(false);
  const [editingBudget, setEditingBudget] = useState<Budget | null>(null);
  const [preselectedCategoryId, setPreselectedCategoryId] = useState<string | undefined>(undefined);

  // Derive distinct active currencies ordered by primary non-archived accounts first
  const availableCurrencies = useMemo(() => {
    const seen = new Set<string>();
    const list: string[] = [];

    const addCode = (code?: string) => {
      if (!code) return;
      const normalized = code.toUpperCase();
      if (!seen.has(normalized)) {
        seen.add(normalized);
        list.push(normalized);
      }
    };

    for (const acc of accounts) {
      if (!acc.isArchived) addCode(acc.currency);
    }
    for (const acc of accounts) {
      addCode(acc.currency);
    }
    for (const b of budgets) {
      addCode(b.currency);
    }
    if (list.length === 0) {
      list.push('USD');
    }
    return list;
  }, [accounts, budgets]);

  // Keep selectedCurrency valid if accounts load asynchronously or change
  useEffect(() => {
    if (!availableCurrencies.includes(selectedCurrency)) {
      setSelectedCurrency(availableCurrencies[0] || 'USD');
    }
  }, [availableCurrencies, selectedCurrency]);

  const activeCurrency = availableCurrencies.includes(selectedCurrency)
    ? selectedCurrency
    : availableCurrencies[0] || 'USD';

  const activePeriodMonths = useMemo(
    () => getRecentMonths(selectedMonth, periodCount),
    [selectedMonth, periodCount]
  );

  const trendMonths = useMemo(
    () => getRecentMonths(selectedMonth, 6),
    [selectedMonth]
  );

  const cashFlowSummary = useMemo(
    () =>
      computeCashFlowSummary(
        transactions,
        accounts,
        categories,
        {
          months: activePeriodMonths,
          trendMonths,
          currency: activeCurrency,
        },
        language
      ),
    [transactions, accounts, categories, activePeriodMonths, trendMonths, activeCurrency, language]
  );

  const budgetOverview = useMemo(
    () =>
      computeBudgetProgress(budgets, transactions, accounts, categories, {
        month: selectedMonth,
        currency: activeCurrency,
      }),
    [budgets, transactions, accounts, categories, selectedMonth, activeCurrency]
  );

  const budgetedCategoryIds = useMemo(
    () => new Set(budgetOverview.items.map((item) => item.budget.categoryId)),
    [budgetOverview.items]
  );

  const currentMonthKey = getCurrentMonthKey();

  const openNewBudgetModal = (categoryId?: string) => {
    setEditingBudget(null);
    setPreselectedCategoryId(categoryId);
    setIsBudgetModalOpen(true);
  };

  const openEditBudgetModal = (budget: Budget) => {
    setEditingBudget(budget);
    setPreselectedCategoryId(budget.categoryId);
    setIsBudgetModalOpen(true);
  };

  const handleInspectCategoryInLedger = (categoryId: string) => {
    const startMonth = activePeriodMonths[0] || selectedMonth;
    const endMonth = activePeriodMonths[activePeriodMonths.length - 1] || selectedMonth;
    const [endY, endM] = endMonth.split('-').map(Number);
    const lastDay = String(new Date(endY, endM, 0).getDate()).padStart(2, '0');

    setFilter(() => ({
      types: ['expense'],
      categoryIds: [categoryId],
      dateFrom: `${startMonth}-01`,
      dateTo: `${endMonth}-${lastDay}`,
    }));
    setActiveTab('ledger');
  };

  // Max value across 6-month trend bars for SVG scaling
  const maxTrendValue = useMemo(() => {
    let maxVal = 0;
    for (const point of cashFlowSummary.monthlyTrend) {
      if (point.income > maxVal) maxVal = point.income;
      if (point.expense > maxVal) maxVal = point.expense;
    }
    return maxVal > 0 ? maxVal : 1;
  }, [cashFlowSummary.monthlyTrend]);

  const activeFocusTrend = useMemo(() => {
    return (
      cashFlowSummary.monthlyTrend.find((pt) => pt.month === selectedMonth) ||
      cashFlowSummary.monthlyTrend[cashFlowSummary.monthlyTrend.length - 1]
    );
  }, [cashFlowSummary.monthlyTrend, selectedMonth]);

  const periodOptions: Array<{ count: 1 | 3 | 6; label: string }> = [
    { count: 1, label: t('periodThisMonth', language) },
    { count: 3, label: t('periodLast3Months', language) },
    { count: 6, label: t('periodLast6Months', language) },
  ];

  return (
    <div className="w-full max-w-md sm:max-w-3xl mx-auto px-4 py-4 pb-nav-safe space-y-4">
      {/* Header Controls Card */}
      <div className="p-4 sm:p-5 rounded-3xl bg-white dark:bg-[#121214] border border-zinc-200 dark:border-zinc-800 shadow-sm space-y-3.5">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h1 className="text-base sm:text-lg font-bold tracking-tight text-zinc-950 dark:text-white">
              {t('analytics', language)}
            </h1>
            <p className="text-xs text-zinc-500 dark:text-zinc-400">
              {t('analyticsSubtitle', language)}
            </p>
          </div>

          <button
            type="button"
            onClick={() => setActiveTab('categories')}
            className="shrink-0 px-3 py-1.5 rounded-xl bg-zinc-100 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 hover:border-zinc-400 dark:hover:border-zinc-600 text-[11px] font-semibold text-zinc-700 dark:text-zinc-300 flex items-center gap-1.5 transition-all cursor-pointer active:scale-95"
          >
            <FolderTree size={13} />
            <span>{t('categories', language)}</span>
          </button>
        </div>

        {/* Month Navigation + Horizon + Currency Bar */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 pt-1 border-t border-zinc-100 dark:border-zinc-800/80">
          {/* Month Stepper */}
          <div className="flex items-center justify-between sm:justify-start gap-1.5">
            <button
              type="button"
              aria-label="Previous Month"
              onClick={() => setSelectedMonth((prev) => shiftMonth(prev, -1))}
              className="w-8 h-8 rounded-xl bg-zinc-100 dark:bg-zinc-900 hover:bg-zinc-200 dark:hover:bg-zinc-800 flex items-center justify-center text-zinc-700 dark:text-zinc-300 transition-colors cursor-pointer"
            >
              <ChevronLeft size={16} />
            </button>

            <button
              type="button"
              onClick={() => setSelectedMonth(currentMonthKey)}
              className="px-3 py-1.5 rounded-xl text-xs font-semibold font-mono text-zinc-900 dark:text-white hover:bg-zinc-100 dark:hover:bg-zinc-900 transition-colors cursor-pointer min-w-[132px] text-center"
              title={currentMonthKey}
            >
              {formatMonthLabel(selectedMonth, language)}
            </button>

            <button
              type="button"
              aria-label="Next Month"
              onClick={() => setSelectedMonth((prev) => shiftMonth(prev, 1))}
              className="w-8 h-8 rounded-xl bg-zinc-100 dark:bg-zinc-900 hover:bg-zinc-200 dark:hover:bg-zinc-800 flex items-center justify-center text-zinc-700 dark:text-zinc-300 transition-colors cursor-pointer"
            >
              <ChevronRight size={16} />
            </button>
          </div>

          {/* Period & Currency Switchers */}
          <div className="flex items-center justify-between sm:justify-end gap-2 flex-wrap">
            <div className="inline-flex items-center p-0.5 rounded-xl bg-zinc-100 dark:bg-zinc-900 border border-zinc-200/80 dark:border-zinc-800">
              {periodOptions.map((opt) => (
                <button
                  key={opt.count}
                  type="button"
                  onClick={() => setPeriodCount(opt.count)}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold transition-all cursor-pointer ${
                    periodCount === opt.count
                      ? 'bg-white dark:bg-zinc-950 text-zinc-950 dark:text-white shadow-sm'
                      : 'text-zinc-500 dark:text-zinc-400 hover:text-zinc-800 dark:hover:text-zinc-200'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            {availableCurrencies.length > 1 ? (
              <div className="inline-flex items-center p-0.5 rounded-xl bg-zinc-100 dark:bg-zinc-900 border border-zinc-200/80 dark:border-zinc-800">
                {availableCurrencies.map((curr) => (
                  <button
                    key={curr}
                    type="button"
                    onClick={() => setSelectedCurrency(curr)}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-mono font-bold transition-all cursor-pointer ${
                      activeCurrency === curr
                        ? 'bg-zinc-950 dark:bg-white text-white dark:text-zinc-950 shadow-sm'
                        : 'text-zinc-500 dark:text-zinc-400 hover:text-zinc-800 dark:hover:text-zinc-200'
                    }`}
                  >
                    {curr}
                  </button>
                ))}
              </div>
            ) : (
              <span className="px-2.5 py-1 rounded-xl bg-zinc-100 dark:bg-zinc-900 text-[11px] font-mono font-bold text-zinc-600 dark:text-zinc-300 border border-zinc-200/80 dark:border-zinc-800">
                {activeCurrency}
              </span>
            )}
          </div>
        </div>
      </div>

      {/* 4 Hero KPI Cards */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        {/* Income */}
        <div className="p-4 rounded-3xl bg-white dark:bg-[#121214] border border-zinc-200 dark:border-zinc-800 shadow-sm">
          <div className="flex items-center justify-between mb-1.5">
            <span className="text-[11px] font-mono uppercase tracking-wider text-zinc-500 dark:text-zinc-400 font-semibold">
              {t('income', language)}
            </span>
            <TrendingUp size={14} className="text-emerald-600 dark:text-emerald-400" />
          </div>
          <p className="text-lg sm:text-xl font-bold font-mono tracking-tight text-emerald-700 dark:text-emerald-400 truncate">
            {formatMoney(cashFlowSummary.totalIncome, activeCurrency, { privacy: isPrivacyMode })}
          </p>
        </div>

        {/* Expense */}
        <div className="p-4 rounded-3xl bg-white dark:bg-[#121214] border border-zinc-200 dark:border-zinc-800 shadow-sm">
          <div className="flex items-center justify-between mb-1.5">
            <span className="text-[11px] font-mono uppercase tracking-wider text-zinc-500 dark:text-zinc-400 font-semibold">
              {t('expense', language)}
            </span>
            <TrendingDown size={14} className="text-rose-600 dark:text-rose-400" />
          </div>
          <p className="text-lg sm:text-xl font-bold font-mono tracking-tight text-zinc-950 dark:text-white truncate">
            {formatMoney(cashFlowSummary.totalExpense, activeCurrency, { privacy: isPrivacyMode })}
          </p>
        </div>

        {/* Net Cash Flow */}
        <div className="p-4 rounded-3xl bg-white dark:bg-[#121214] border border-zinc-200 dark:border-zinc-800 shadow-sm">
          <div className="flex items-center justify-between mb-1.5">
            <span className="text-[11px] font-mono uppercase tracking-wider text-zinc-500 dark:text-zinc-400 font-semibold">
              {t('netCashFlow', language)}
            </span>
            <Wallet size={14} className="text-zinc-500 dark:text-zinc-400" />
          </div>
          <p
            className={`text-lg sm:text-xl font-bold font-mono tracking-tight truncate ${
              cashFlowSummary.netCashFlow > 0
                ? 'text-emerald-700 dark:text-emerald-400'
                : cashFlowSummary.netCashFlow < 0
                ? 'text-rose-600 dark:text-rose-400'
                : 'text-zinc-900 dark:text-white'
            }`}
          >
            {formatMoney(cashFlowSummary.netCashFlow, activeCurrency, {
              privacy: isPrivacyMode,
              showSign: true,
            })}
          </p>
        </div>

        {/* Savings Rate */}
        <div className="p-4 rounded-3xl bg-white dark:bg-[#121214] border border-zinc-200 dark:border-zinc-800 shadow-sm">
          <div className="flex items-center justify-between mb-1.5">
            <span className="text-[11px] font-mono uppercase tracking-wider text-zinc-500 dark:text-zinc-400 font-semibold">
              {t('savingsRate', language)}
            </span>
            <Sparkles size={14} className="text-zinc-500 dark:text-zinc-400" />
          </div>
          <div className="flex items-baseline justify-between gap-1">
            <p className="text-lg sm:text-xl font-bold font-mono tracking-tight text-zinc-950 dark:text-white">
              {isPrivacyMode
                ? '••••'
                : cashFlowSummary.totalIncome > 0
                ? `${cashFlowSummary.savingsRate}%`
                : '—'}
            </p>
            <span className="text-[10px] font-mono text-zinc-400 dark:text-zinc-500">
              {cashFlowSummary.transactionCount} tx
            </span>
          </div>
        </div>
      </div>

      {/* 6-Month Cash Flow Interactive SVG Bar Chart */}
      <div className="p-4 sm:p-5 rounded-3xl bg-white dark:bg-[#121214] border border-zinc-200 dark:border-zinc-800 shadow-sm space-y-3">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div className="flex items-center gap-2">
            <span className="text-xs font-mono uppercase tracking-wider text-zinc-500 dark:text-zinc-400 font-semibold">
              {t('cashFlowTrend', language)}
            </span>
            {activeFocusTrend && (
              <span className="text-[11px] font-mono text-zinc-400 dark:text-zinc-500">
                · {activeFocusTrend.shortLabel}
              </span>
            )}
          </div>

          {/* Legend */}
          <div className="flex items-center gap-3 text-[11px] text-zinc-500 dark:text-zinc-400">
            <span className="flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-sm bg-emerald-500 inline-block" />
              <span>{t('income', language)}</span>
            </span>
            <span className="flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-sm bg-zinc-900 dark:bg-zinc-200 inline-block" />
              <span>{t('expense', language)}</span>
            </span>
          </div>
        </div>

        {/* Active Month Readout */}
        {activeFocusTrend && (
          <div className="flex items-center gap-4 px-3 py-2 rounded-2xl bg-zinc-50 dark:bg-zinc-900/60 border border-zinc-100 dark:border-zinc-800/80 text-xs font-mono">
            <span className="font-semibold text-zinc-700 dark:text-zinc-300">
              {formatMonthLabel(activeFocusTrend.month, language, true)}
            </span>
            <span className="text-emerald-600 dark:text-emerald-400">
              +{formatMoney(activeFocusTrend.income, activeCurrency, { privacy: isPrivacyMode })}
            </span>
            <span className="text-zinc-900 dark:text-zinc-100">
              -{formatMoney(activeFocusTrend.expense, activeCurrency, { privacy: isPrivacyMode })}
            </span>
          </div>
        )}

        <div className="w-full overflow-hidden">
          <svg
            viewBox="0 0 360 132"
            className="w-full h-36 sm:h-40 select-none"
            role="img"
            aria-label={t('cashFlowTrend', language)}
          >
            {/* Subtle horizontal gridlines */}
            {[20, 56, 92].map((y) => (
              <line
                key={y}
                x1="8"
                x2="352"
                y1={y}
                y2={y}
                stroke="currentColor"
                className="text-zinc-200 dark:text-zinc-800"
                strokeWidth="1"
                strokeDasharray="3 3"
              />
            ))}

            {/* Baseline */}
            <line
              x1="8"
              x2="352"
              y1="104"
              y2="104"
              stroke="currentColor"
              className="text-zinc-300 dark:text-zinc-700"
              strokeWidth="1"
            />

            {cashFlowSummary.monthlyTrend.map((point, index) => {
              const slotWidth = 344 / Math.max(1, cashFlowSummary.monthlyTrend.length);
              const centerX = 8 + slotWidth * index + slotWidth / 2;
              const barWidth = 12;
              const chartHeight = 84;

              const incomeH = isPrivacyMode
                ? point.income > 0
                  ? 28
                  : 3
                : point.income > 0
                ? Math.max(4, Math.round((point.income / maxTrendValue) * chartHeight))
                : 3;

              const expenseH = isPrivacyMode
                ? point.expense > 0
                  ? 22
                  : 3
                : point.expense > 0
                ? Math.max(4, Math.round((point.expense / maxTrendValue) * chartHeight))
                : 3;

              const isSelected = point.month === selectedMonth;
              const isInPeriod = activePeriodMonths.includes(point.month);

              return (
                <g
                  key={point.month}
                  onClick={() => setSelectedMonth(point.month)}
                  className="cursor-pointer group"
                >
                  {isSelected && (
                    <rect
                      x={centerX - 20}
                      y={10}
                      width={40}
                      height={118}
                      rx={8}
                      className="fill-zinc-100/90 dark:fill-zinc-800/50"
                    />
                  )}

                  {/* Income Bar */}
                  <rect
                    x={centerX - barWidth - 2}
                    y={104 - incomeH}
                    width={barWidth}
                    height={incomeH}
                    rx={4}
                    className={`transition-all duration-300 ${
                      isInPeriod
                        ? 'fill-emerald-500 dark:fill-emerald-400'
                        : 'fill-emerald-500/45 dark:fill-emerald-400/40 group-hover:fill-emerald-500'
                    }`}
                  >
                    <title>
                      {`${point.shortLabel} ${t('income', language)}: ${formatMoney(
                        point.income,
                        activeCurrency,
                        { privacy: isPrivacyMode }
                      )}`}
                    </title>
                  </rect>

                  {/* Expense Bar */}
                  <rect
                    x={centerX + 2}
                    y={104 - expenseH}
                    width={barWidth}
                    height={expenseH}
                    rx={4}
                    className={`transition-all duration-300 ${
                      isInPeriod
                        ? 'fill-zinc-900 dark:fill-zinc-100'
                        : 'fill-zinc-400/70 dark:fill-zinc-600 group-hover:fill-zinc-800 dark:group-hover:fill-zinc-200'
                    }`}
                  >
                    <title>
                      {`${point.shortLabel} ${t('expense', language)}: ${formatMoney(
                        point.expense,
                        activeCurrency,
                        { privacy: isPrivacyMode }
                      )}`}
                    </title>
                  </rect>

                  {/* Month Label */}
                  <text
                    x={centerX}
                    y={121}
                    textAnchor="middle"
                    className={`text-[10px] font-mono ${
                      isSelected
                        ? 'fill-zinc-950 dark:fill-white font-bold'
                        : 'fill-zinc-400 dark:fill-zinc-500'
                    }`}
                  >
                    {point.shortLabel}
                  </text>
                </g>
              );
            })}
          </svg>
        </div>
      </div>

      {/* Main Content Split: Monthly Budgets & Spending by Category */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        {/* Monthly Budgets Card */}
        <section className="p-4 sm:p-5 rounded-3xl bg-white dark:bg-[#121214] border border-zinc-200 dark:border-zinc-800 shadow-sm space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div>
              <div className="flex items-center gap-1.5">
                <Target size={15} className="text-zinc-800 dark:text-zinc-200" />
                <h2 className="text-sm font-bold text-zinc-950 dark:text-white">
                  {t('monthlyBudgets', language)}
                </h2>
              </div>
              <p className="text-[11px] font-mono text-zinc-400 dark:text-zinc-500 mt-0.5">
                {formatMonthLabel(selectedMonth, language)}
              </p>
            </div>

            <button
              type="button"
              onClick={() => openNewBudgetModal()}
              className="px-3 py-1.5 rounded-xl bg-zinc-950 dark:bg-white text-white dark:text-zinc-950 text-xs font-semibold flex items-center gap-1 hover:opacity-90 active:scale-95 transition-all shadow-sm cursor-pointer"
            >
              <Plus size={14} />
              <span>{t('setBudget', language)}</span>
            </button>
          </div>

          {budgetOverview.items.length === 0 ? (
            <div className="py-8 px-4 rounded-2xl bg-zinc-50 dark:bg-zinc-900/40 border border-dashed border-zinc-200 dark:border-zinc-800 text-center space-y-2.5">
              <p className="text-xs text-zinc-500 dark:text-zinc-400 leading-relaxed">
                {t('noBudgetsYet', language)}
              </p>
              <button
                type="button"
                onClick={() => openNewBudgetModal()}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-zinc-950 dark:bg-white text-white dark:text-zinc-950 text-xs font-semibold hover:opacity-90 cursor-pointer"
              >
                <Plus size={13} />
                <span>{t('setBudget', language)}</span>
              </button>
            </div>
          ) : (
            <div className="space-y-3.5">
              {/* Total Budget Summary Bar */}
              <div className="p-3 rounded-2xl bg-zinc-50 dark:bg-zinc-900/60 border border-zinc-100 dark:border-zinc-800/80 space-y-1.5">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="font-semibold text-zinc-600 dark:text-zinc-300">
                    {t('totalBudgeted', language)}
                  </span>
                  <span className="font-mono font-bold text-zinc-950 dark:text-white">
                    {formatMoney(budgetOverview.totalSpent, activeCurrency, {
                      privacy: isPrivacyMode,
                    })}{' '}
                    /{' '}
                    {formatMoney(budgetOverview.totalBudgeted, activeCurrency, {
                      privacy: isPrivacyMode,
                    })}
                  </span>
                </div>
                <div className="w-full h-1.5 rounded-full bg-zinc-200 dark:bg-zinc-800 overflow-hidden">
                  <div
                    className={`h-full rounded-full transition-all duration-300 ${
                      budgetOverview.totalSpent > budgetOverview.totalBudgeted
                        ? 'bg-rose-500'
                        : 'bg-zinc-950 dark:bg-white'
                    }`}
                    style={{
                      width: `${
                        budgetOverview.totalBudgeted > 0
                          ? Math.min(
                              100,
                              Math.round(
                                (budgetOverview.totalSpent / budgetOverview.totalBudgeted) * 100
                              )
                            )
                          : 0
                      }%`,
                    }}
                  />
                </div>
              </div>

              {/* Per-Category Budget Progress List */}
              <div className="space-y-2.5">
                {budgetOverview.items.map((item) => {
                  const statusColor =
                    item.status === 'over'
                      ? 'text-rose-600 dark:text-rose-400 bg-rose-50 dark:bg-rose-950/30 border-rose-200 dark:border-rose-900/50'
                      : item.status === 'warning'
                      ? 'text-amber-700 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/30 border-amber-200 dark:border-amber-900/50'
                      : 'text-zinc-600 dark:text-zinc-300 bg-zinc-100 dark:bg-zinc-800/80 border-zinc-200 dark:border-zinc-700/60';

                  const barColor =
                    item.status === 'over'
                      ? 'bg-rose-500'
                      : item.status === 'warning'
                      ? 'bg-amber-500'
                      : 'bg-zinc-900 dark:bg-zinc-100';

                  const statusText =
                    item.status === 'over'
                      ? t('overBudget', language)
                      : item.status === 'warning'
                      ? t('nearLimit', language)
                      : t('onTrack', language);

                  return (
                    <button
                      key={item.budget.id}
                      type="button"
                      onClick={() => openEditBudgetModal(item.budget)}
                      className="w-full text-left p-3 rounded-2xl border border-zinc-200/80 dark:border-zinc-800 hover:border-zinc-400 dark:hover:border-zinc-600 bg-white dark:bg-zinc-950/40 transition-all space-y-2 cursor-pointer"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2 min-w-0">
                          <div
                            className="w-8 h-8 rounded-xl flex items-center justify-center shrink-0"
                            style={{
                              backgroundColor: `${item.categoryColor || '#18181B'}18`,
                              color: item.categoryColor || '#18181B',
                            }}
                          >
                            <Icon name={item.categoryIcon || 'Tag'} size={15} />
                          </div>
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5">
                              <span className="text-xs font-semibold text-zinc-900 dark:text-white truncate">
                                {item.categoryName || t('uncategorized', language)}
                              </span>
                              {item.budget.month === 'recurring' && (
                                <Repeat
                                  size={11}
                                  className="text-zinc-400 dark:text-zinc-500 shrink-0"
                                  aria-label={t('everyMonthRecurring', language)}
                                />
                              )}
                            </div>
                            <span
                              className={`inline-block text-[10px] font-medium px-1.5 py-0.5 rounded-md border mt-0.5 ${statusColor}`}
                            >
                              {statusText} · {item.percentUsed}%
                            </span>
                          </div>
                        </div>

                        <div className="text-right shrink-0">
                          <p className="text-xs font-mono font-bold text-zinc-950 dark:text-white">
                            {formatMoney(item.spent, activeCurrency, { privacy: isPrivacyMode })}
                          </p>
                          <p className="text-[10px] font-mono text-zinc-400 dark:text-zinc-500">
                            / {formatMoney(item.budget.amount, activeCurrency, { privacy: isPrivacyMode })}
                          </p>
                        </div>
                      </div>

                      <div className="w-full h-1.5 rounded-full bg-zinc-100 dark:bg-zinc-800 overflow-hidden">
                        <div
                          className={`h-full rounded-full transition-all duration-300 ${barColor}`}
                          style={{ width: `${Math.min(100, item.percentUsed)}%` }}
                        />
                      </div>

                      <div className="flex items-center justify-between text-[11px] font-mono text-zinc-500 dark:text-zinc-400">
                        <span>
                          {item.remaining >= 0
                            ? `${t('remaining', language)}: ${formatMoney(
                                item.remaining,
                                activeCurrency,
                                { privacy: isPrivacyMode }
                              )}`
                            : `${t('overBudget', language)}: ${formatMoney(
                                Math.abs(item.remaining),
                                activeCurrency,
                                { privacy: isPrivacyMode }
                              )}`}
                        </span>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </section>

        {/* Spending by Category Card */}
        <section className="p-4 sm:p-5 rounded-3xl bg-white dark:bg-[#121214] border border-zinc-200 dark:border-zinc-800 shadow-sm space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-bold text-zinc-950 dark:text-white">
                {t('spendingByCategory', language)}
              </h2>
              <p className="text-[11px] font-mono text-zinc-400 dark:text-zinc-500 mt-0.5">
                {periodOptions.find((p) => p.count === periodCount)?.label} ·{' '}
                {formatMonthLabel(selectedMonth, language, true)}
              </p>
            </div>
            <span className="text-xs font-mono font-bold text-zinc-900 dark:text-white">
              {formatMoney(cashFlowSummary.totalExpense, activeCurrency, { privacy: isPrivacyMode })}
            </span>
          </div>

          {cashFlowSummary.categoryBreakdown.length === 0 ? (
            <div className="py-10 px-4 rounded-2xl bg-zinc-50 dark:bg-zinc-900/40 border border-dashed border-zinc-200 dark:border-zinc-800 text-center">
              <p className="text-xs text-zinc-500 dark:text-zinc-400">
                {t('noSpendingPeriod', language)}
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              {cashFlowSummary.categoryBreakdown.map((item) => (
                <div
                  key={item.categoryId}
                  className="p-2.5 rounded-2xl border border-zinc-100 dark:border-zinc-800/80 hover:border-zinc-300 dark:hover:border-zinc-700 transition-colors space-y-2"
                >
                  <div className="flex items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => handleInspectCategoryInLedger(item.categoryId)}
                      className="flex items-center gap-2.5 min-w-0 flex-1 text-left cursor-pointer group"
                    >
                      <div
                        className="w-8 h-8 rounded-xl flex items-center justify-center shrink-0"
                        style={{
                          backgroundColor: `${item.color}18`,
                          color: item.color,
                        }}
                      >
                        <Icon name={item.icon} size={15} />
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1">
                          <span className="text-xs font-semibold text-zinc-900 dark:text-white truncate group-hover:underline">
                            {item.name}
                          </span>
                          <ArrowUpRight
                            size={12}
                            className="text-zinc-400 opacity-0 group-hover:opacity-100 transition-opacity shrink-0"
                          />
                        </div>
                        <span className="text-[10px] font-mono text-zinc-400 dark:text-zinc-500">
                          {item.percentage}%
                        </span>
                      </div>
                    </button>

                    <div className="flex items-center gap-2 shrink-0">
                      <span className="text-xs font-mono font-bold text-zinc-950 dark:text-white">
                        {formatMoney(item.amount, activeCurrency, { privacy: isPrivacyMode })}
                      </span>

                      {item.categoryId !== 'uncategorized' &&
                        !budgetedCategoryIds.has(item.categoryId) && (
                          <button
                            type="button"
                            onClick={() => openNewBudgetModal(item.categoryId)}
                            title={t('setBudget', language)}
                            aria-label={`${t('setBudget', language)} ${item.name}`}
                            className="w-7 h-7 rounded-xl bg-zinc-100 dark:bg-zinc-900 hover:bg-zinc-950 dark:hover:bg-white text-zinc-600 dark:text-zinc-400 hover:text-white dark:hover:text-zinc-950 flex items-center justify-center transition-colors cursor-pointer"
                          >
                            <Target size={12} />
                          </button>
                        )}
                    </div>
                  </div>

                  <div className="w-full h-1.5 rounded-full bg-zinc-100 dark:bg-zinc-800 overflow-hidden">
                    <div
                      className="h-full rounded-full transition-all duration-300"
                      style={{
                        width: `${Math.min(100, item.percentage)}%`,
                        backgroundColor: item.color || '#18181B',
                      }}
                    />
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>

      {/* Budget Create / Edit Modal */}
      <BudgetModal
        isOpen={isBudgetModalOpen}
        onClose={() => {
          setIsBudgetModalOpen(false);
          setEditingBudget(null);
          setPreselectedCategoryId(undefined);
        }}
        editingBudget={editingBudget}
        categories={categories}
        existingBudgets={budgets}
        defaultMonth={selectedMonth}
        defaultCurrency={activeCurrency}
        defaultCategoryId={preselectedCategoryId}
      />
    </div>
  );
};
