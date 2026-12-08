import { useEffect, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { DEMO } from "../../lib/store";
import { todayIso } from "../../lib/todayIso";
import { VALID_MONTH, api, generateForMonth, monthOf, monthWriter, type Month, type MonthSummary, type RecurringDoc, type Rule, type Targets } from "../../lib/budget";

export type ViewMode = { month: string; data: Month; summary: MonthSummary[] };

const monthFromUrl = () => VALID_MONTH.test(location.hash.slice(1)) ? location.hash.slice(1) : monthOf(new Date());

export function useBudgetData() {
  const qc = useQueryClient();
  const [month, setMonth] = useState(monthFromUrl);
  const [reload, setReload] = useState(0);
  const [viewMode, setViewMode] = useState<ViewMode | null>(null);
  const [targets, setTargets] = useState<Targets | null>(null);
  const [rules, setRules] = useState<Rule[] | null>(null); // null: no rules (the panel is hidden)
  const [recurring, setRecurring] = useState<RecurringDoc | null>(null); // null: not loaded (no panel and no entries created)
  const [error, setError] = useState<string | null>(null);
  const recurringRef = useRef(recurring);
  recurringRef.current = recurring;
  const creating = useRef<string | null>(null);

  // Month, 12-month summary, targets and rules (targets and rules only the first time). Goes through TanStack Query for the
  // header's "Atualizado às", but the state lives here (ETag and edits).
  useEffect(() => {
    let alive = true;
    const m = month;
    void qc.fetchQuery({
      queryKey: ["orcamento", m, reload], staleTime: 0, gcTime: 0, retry: false,
      queryFn: () => Promise.all([
        targets ? null : api.getTargets(), api.getMonth(m), api.getSummary(m), rules ? null : api.getRules().catch(() => null),
        recurring ? null : api.getRecurring().catch(() => null),
      ]),
    }).then(([newTargets, payload, summary, newRules, newRecurring]) => {
      if (!alive) return;
      if (newTargets) setTargets(newTargets);
      if (newRules) setRules(newRules.rules);
      if (newRecurring) setRecurring(newRecurring);
      setViewMode({ month: m, data: payload, summary });
      setError(null);
    }).catch(e => { if (alive) setError(e instanceof Error ? e.message : String(e)); });
    return () => { alive = false; };
  }, [month, reload]);

  // Recurring entries: opening a month (current or earlier) creates the missing ones. The month is saved before the rules are
  // marked as created; if the save fails nothing is marked and the next visit tries again.
  useEffect(() => {
    if (!viewMode || !recurring) return;
    const m = viewMode.month, r = generateForMonth(m, viewMode.data, recurring, todayIso());
    if (!r.created && r.rules.length === (recurring.generated[m]?.length ?? 0)) return;
    if (creating.current === m) return;
    creating.current = m;
    void (async () => {
      try {
        if (r.created) {
          setViewMode(v => v && v.month === m ? { ...v, data: r.month } : v);
          monthWriter.schedule(m, r.month);
          if ((await monthWriter.flush()) !== true) return;
        }
        const current = recurringRef.current ?? recurring;
        const doc: RecurringDoc = { rules: current.rules, generated: { ...current.generated, [m]: r.rules } };
        // demo mode saves nothing: without the marker the month is created again on return, like the rest of the demo
        if (!(await api.saveRecurring(doc)) && !DEMO) { setRecurring(doc); void qc.invalidateQueries({ queryKey: ["orcamento-futuro"] }); }
      } finally { creating.current = null; }
    })();
  }, [viewMode?.month, recurring]);

  // The Planner (Tools) uses the budget summary: leaving this page makes it refetch
  useEffect(() => () => { void monthWriter.flush(); void qc.invalidateQueries({ queryKey: ["planejador-orcamento"] }); }, []);

  const openMonth = (k: string) => {
    history.replaceState(null, "", "#" + k);
    if (k === month) setReload(n => n + 1); else setMonth(k);
  };

  return { month, openMonth, viewMode, setViewMode, targets, setTargets, rules, setRules, recurring, setRecurring, error };
}
