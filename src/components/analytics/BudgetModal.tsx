import React, { useEffect, useState, useMemo, useCallback } from 'react';
import { Modal } from '../common/Modal';
import { ConfirmModal } from '../common/ConfirmModal';
import { Icon } from '../common/Icon';
import { LedgerRepository } from '../../db/repository';
import { useAppStore } from '../../store/useAppStore';
import { Budget, Category } from '@contracts/api';
import { CURRENCIES, getCurrency, toMinorUnits, toMajorUnits } from '../../utils/money';
import { generateId } from '../../utils/id';
import { formatMonthLabel } from '../../utils/analytics';
import { t } from '../../i18n';
import { Repeat, Calendar, Trash2, AlertCircle } from 'lucide-react';

export interface BudgetModalProps {
  isOpen: boolean;
  onClose: () => void;
  editingBudget: Budget | null;
  categories: Category[];
  existingBudgets: Budget[];
  defaultMonth: string;
  defaultCurrency: string;
  defaultCategoryId?: string;
}

export const BudgetModal: React.FC<BudgetModalProps> = ({
  isOpen,
  onClose,
  editingBudget,
  categories,
  existingBudgets,
  defaultMonth,
  defaultCurrency,
  defaultCategoryId,
}) => {
  const { language, userProfile } = useAppStore();

  const expenseCategories = useMemo(() => {
    const expenses = categories.filter((c) => c.type === 'expense');
    const parents = expenses
      .filter((c) => !c.parentId)
      .sort((a, b) => a.order - b.order);
    const childrenByParent = new Map<string, Category[]>();
    for (const c of expenses) {
      if (c.parentId) {
        const list = childrenByParent.get(c.parentId) || [];
        list.push(c);
        childrenByParent.set(c.parentId, list);
      }
    }

    const ordered: Array<{ category: Category; parentName?: string }> = [];
    for (const parent of parents) {
      ordered.push({ category: parent });
      const children = (childrenByParent.get(parent.id) || []).sort((a, b) => a.order - b.order);
      for (const child of children) {
        ordered.push({ category: child, parentName: parent.name });
      }
    }

    // Include orphaned expense subcategories just in case
    const includedIds = new Set(ordered.map((o) => o.category.id));
    for (const c of expenses) {
      if (!includedIds.has(c.id)) {
        ordered.push({ category: c });
      }
    }

    return ordered;
  }, [categories]);

  const [categoryId, setCategoryId] = useState('');
  const [currency, setCurrency] = useState(defaultCurrency || 'USD');
  const [amountStr, setAmountStr] = useState('');
  const [frequency, setFrequency] = useState<'recurring' | 'monthly'>('recurring');
  const [targetMonth, setTargetMonth] = useState(defaultMonth);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');
  const [isDeleteConfirmOpen, setIsDeleteConfirmOpen] = useState(false);

  useEffect(() => {
    if (!isOpen) return;

    if (editingBudget) {
      setCategoryId(editingBudget.categoryId);
      setCurrency(editingBudget.currency);
      setAmountStr(String(toMajorUnits(editingBudget.amount, editingBudget.currency)));
      if (editingBudget.month === 'recurring') {
        setFrequency('recurring');
        setTargetMonth(defaultMonth);
      } else {
        setFrequency('monthly');
        setTargetMonth(editingBudget.month);
      }
    } else {
      const initialCatId =
        defaultCategoryId && expenseCategories.some((e) => e.category.id === defaultCategoryId)
          ? defaultCategoryId
          : expenseCategories[0]?.category.id || '';
      setCategoryId(initialCatId);
      setCurrency(defaultCurrency || 'USD');
      setAmountStr('');
      setFrequency('recurring');
      setTargetMonth(defaultMonth);
    }
    setErrorMessage('');
    setIsDeleteConfirmOpen(false);
  }, [isOpen, editingBudget, defaultCategoryId, defaultCurrency, defaultMonth, expenseCategories]);

  const handleClose = useCallback(() => {
    setIsDeleteConfirmOpen(false);
    setErrorMessage('');
    onClose();
  }, [onClose]);

  const selectedCategoryObj = expenseCategories.find((e) => e.category.id === categoryId)?.category;
  const currencyDef = getCurrency(currency);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitting) return;

    if (!categoryId) {
      setErrorMessage(
        language === 'km'
          ? 'សូមជ្រើសរើសចំណាត់ថ្នាក់ចំណាយ'
          : 'Please select an expense category'
      );
      return;
    }

    const minorUnits = toMinorUnits(amountStr, currency);
    if (minorUnits <= 0) {
      setErrorMessage(
        language === 'km'
          ? 'សូមបញ្ចូលកម្រិតថវិកាធំជាងសូន្យ'
          : 'Please enter a budget limit greater than zero'
      );
      return;
    }

    const effectiveMonth = frequency === 'recurring' ? 'recurring' : targetMonth || defaultMonth;
    const now = new Date().toISOString();

    setErrorMessage('');
    setIsSubmitting(true);
    try {
      // Avoid creating duplicate rows for identical (categoryId, month, currency)
      const duplicate = !editingBudget
        ? existingBudgets.find(
            (b) =>
              b.categoryId === categoryId &&
              b.month === effectiveMonth &&
              b.currency === currency
          )
        : undefined;

      const budgetRecord: Budget = {
        id: editingBudget?.id || duplicate?.id || generateId('bgt'),
        userId: editingBudget?.userId || duplicate?.userId || userProfile?.id,
        categoryId,
        month: effectiveMonth,
        currency,
        amount: minorUnits,
        rollover: editingBudget?.rollover || false,
        createdAt: editingBudget?.createdAt || duplicate?.createdAt || now,
        updatedAt: now,
      };

      await LedgerRepository.saveBudget(budgetRecord);
      handleClose();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to save budget';
      setErrorMessage(msg);
    } finally {
      setIsSubmitting(false);
    }
  };

  const executeDeleteBudget = async () => {
    if (!editingBudget || isSubmitting) return;
    setIsSubmitting(true);
    try {
      await LedgerRepository.deleteBudget(editingBudget.id);
      handleClose();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to delete budget';
      setErrorMessage(msg);
      setIsDeleteConfirmOpen(false);
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <>
      <Modal
        isOpen={isOpen}
        onClose={handleClose}
        title={editingBudget ? t('editBudget', language) : t('setBudget', language)}
        subtitle={
          selectedCategoryObj
            ? `${selectedCategoryObj.name} · ${
                frequency === 'recurring'
                  ? t('everyMonthRecurring', language)
                  : formatMonthLabel(targetMonth || defaultMonth, language)
              }`
            : t('monthlyBudgets', language)
        }
        maxWidth="md"
      >
        <form onSubmit={handleSubmit} className="space-y-4">
          {errorMessage && (
            <div className="p-3 rounded-2xl bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-900/60 flex items-center gap-2 text-xs text-rose-700 dark:text-rose-300 font-medium">
              <AlertCircle size={15} className="shrink-0" />
              <span>{errorMessage}</span>
            </div>
          )}

          {/* Category Picker */}
          <div>
            <label
              htmlFor="budget-category-select"
              className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1"
            >
              {t('category', language)} *
            </label>
            <div className="relative flex items-center">
              {selectedCategoryObj && (
                <div
                  className="w-8 h-8 rounded-xl flex items-center justify-center shrink-0 mr-2"
                  style={{
                    backgroundColor: `${selectedCategoryObj.color}18`,
                    color: selectedCategoryObj.color,
                  }}
                >
                  <Icon name={selectedCategoryObj.icon} size={15} />
                </div>
              )}
              <select
                id="budget-category-select"
                value={categoryId}
                onChange={(e) => setCategoryId(e.target.value)}
                disabled={expenseCategories.length === 0}
                className="w-full px-3 py-2.5 rounded-2xl bg-zinc-100 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-xs text-zinc-900 dark:text-white outline-none focus:border-zinc-400 dark:focus:border-zinc-600"
              >
                {expenseCategories.length === 0 ? (
                  <option value="">{t('selectCategory', language)}</option>
                ) : (
                  expenseCategories.map(({ category, parentName }) => (
                    <option key={category.id} value={category.id}>
                      {parentName ? `${parentName} > ${category.name}` : category.name}
                    </option>
                  ))
                )}
              </select>
            </div>
          </div>

          {/* Budget Limit & Currency */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label
                htmlFor="budget-limit-input"
                className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1"
              >
                {t('budgetLimit', language)} ({currencyDef.symbol}) *
              </label>
              <input
                id="budget-limit-input"
                type="number"
                inputMode="decimal"
                step={currencyDef.decimals === 0 ? '1' : '0.01'}
                min="0"
                required
                placeholder={currencyDef.decimals === 0 ? '200000' : '250.00'}
                value={amountStr}
                onChange={(e) => setAmountStr(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-2xl bg-zinc-100 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-sm text-zinc-900 dark:text-white font-mono outline-none focus:border-zinc-400 dark:focus:border-zinc-600"
              />
            </div>

            <div>
              <label
                htmlFor="budget-currency-select"
                className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1"
              >
                {t('currency', language)}
              </label>
              <select
                id="budget-currency-select"
                value={currency}
                onChange={(e) => setCurrency(e.target.value)}
                className="w-full px-3 py-2.5 rounded-2xl bg-zinc-100 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-xs text-zinc-900 dark:text-white outline-none focus:border-zinc-400 dark:focus:border-zinc-600"
              >
                {Object.values(CURRENCIES).map((curr) => (
                  <option key={curr.code} value={curr.code}>
                    {curr.code} ({curr.symbol})
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Frequency Selector */}
          <div>
            <span className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1.5">
              {t('budgetFrequency', language)}
            </span>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setFrequency('recurring')}
                className={`p-2.5 rounded-2xl border text-xs font-semibold flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                  frequency === 'recurring'
                    ? 'bg-zinc-950 dark:bg-white text-white dark:text-zinc-950 border-zinc-950 dark:border-white shadow-sm'
                    : 'bg-zinc-50 dark:bg-zinc-900/60 text-zinc-600 dark:text-zinc-400 border-zinc-200 dark:border-zinc-800 hover:text-zinc-950 dark:hover:text-white'
                }`}
              >
                <Repeat size={13} />
                <span>{t('everyMonthRecurring', language)}</span>
              </button>

              <button
                type="button"
                onClick={() => setFrequency('monthly')}
                className={`p-2.5 rounded-2xl border text-xs font-semibold flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                  frequency === 'monthly'
                    ? 'bg-zinc-950 dark:bg-white text-white dark:text-zinc-950 border-zinc-950 dark:border-white shadow-sm'
                    : 'bg-zinc-50 dark:bg-zinc-900/60 text-zinc-600 dark:text-zinc-400 border-zinc-200 dark:border-zinc-800 hover:text-zinc-950 dark:hover:text-white'
                }`}
              >
                <Calendar size={13} />
                <span>{t('thisMonthOnly', language)}</span>
              </button>
            </div>

            {frequency === 'monthly' && (
              <div className="mt-2">
                <input
                  type="month"
                  aria-label="Target Month"
                  value={targetMonth}
                  onChange={(e) => setTargetMonth(e.target.value || defaultMonth)}
                  className="w-full px-3.5 py-2 rounded-2xl bg-zinc-100 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-xs font-mono text-zinc-900 dark:text-white outline-none focus:border-zinc-400 dark:focus:border-zinc-600"
                />
              </div>
            )}
          </div>

          {/* Actions */}
          <div className="flex flex-col-reverse sm:flex-row items-stretch sm:items-center justify-between gap-2 pt-3 border-t border-zinc-200 dark:border-zinc-800">
            {editingBudget ? (
              <button
                type="button"
                onClick={() => setIsDeleteConfirmOpen(true)}
                className="text-xs text-rose-600 dark:text-rose-400 hover:text-rose-700 flex items-center justify-center gap-1 py-2 px-3 rounded-xl hover:bg-rose-50 dark:hover:bg-rose-950/30 transition-colors cursor-pointer"
              >
                <Trash2 size={14} />
                <span>{t('delete', language)}</span>
              </button>
            ) : (
              <div />
            )}

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleClose}
                className="flex-1 sm:flex-none px-4 py-2.5 text-xs rounded-xl border border-zinc-200 dark:border-zinc-800 text-zinc-600 dark:text-zinc-400 hover:text-zinc-950 dark:hover:text-white text-center cursor-pointer"
              >
                {t('cancel', language)}
              </button>
              <button
                type="submit"
                disabled={isSubmitting || expenseCategories.length === 0}
                className="flex-1 sm:flex-none px-6 py-2.5 text-xs rounded-xl bg-zinc-950 dark:bg-white text-white dark:text-zinc-950 font-semibold hover:opacity-90 text-center shadow-sm disabled:opacity-50 cursor-pointer"
              >
                {t('save', language)}
              </button>
            </div>
          </div>
        </form>
      </Modal>

      <ConfirmModal
        isOpen={isDeleteConfirmOpen && isOpen}
        onClose={() => setIsDeleteConfirmOpen(false)}
        onConfirm={executeDeleteBudget}
        title={t('deleteBudget', language)}
        message={t('deleteBudgetConfirm', language)}
        confirmLabel={t('delete', language)}
        tone="danger"
        isLoading={isSubmitting}
      />
    </>
  );
};
