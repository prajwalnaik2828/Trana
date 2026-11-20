/**
 * Utility for computing client-side diff between two plans.
 * Used by Plan screen (Phase 5) and What-If screen (Phase 8).
 * Owner: Person C (Command).
 */

export function computePlanDiff(oldP, newP, campMap = new Map()) {
  if (!oldP || !newP) return null;

  const oldVersion = oldP.state_version;
  const newVersion = newP.state_version;

  const oldMap = new Map();
  (oldP.allocations || []).forEach((a) => {
    oldMap.set(`${a.camp_id}:${a.item}`, a);
  });

  const newMap = new Map();
  (newP.allocations || []).forEach((a) => {
    newMap.set(`${a.camp_id}:${a.item}`, a);
  });

  const quantityChanges = [];
  const linesAdded = [];
  const linesRemoved = [];

  newMap.forEach((newA, key) => {
    const oldA = oldMap.get(key);
    const campName = (campMap && campMap.get(newA.camp_id)?.name) || newA.camp_id;
    if (!oldA) {
      linesAdded.push({
        camp_id: newA.camp_id,
        camp_name: campName,
        item: newA.item,
        quantity: newA.quantity,
        unit: newA.unit,
      });
    } else if (oldA.quantity !== newA.quantity) {
      quantityChanges.push({
        camp_id: newA.camp_id,
        camp_name: campName,
        item: newA.item,
        before: oldA.quantity,
        after: newA.quantity,
        diff: newA.quantity - oldA.quantity,
        unit: newA.unit,
      });
    }
  });

  oldMap.forEach((oldA, key) => {
    if (!newMap.has(key)) {
      const campName = (campMap && campMap.get(oldA.camp_id)?.name) || oldA.camp_id;
      linesRemoved.push({
        camp_id: oldA.camp_id,
        camp_name: campName,
        item: oldA.item,
        quantity: oldA.quantity,
        unit: oldA.unit,
      });
    }
  });

  const oldNotesSet = new Set(oldP.notes || []);
  const newNotes = (newP.notes || []).filter((n) => !oldNotesSet.has(n));

  const changed =
    oldVersion !== newVersion ||
    quantityChanges.length > 0 ||
    linesAdded.length > 0 ||
    linesRemoved.length > 0;

  return {
    changed,
    oldVersion,
    newVersion,
    quantityChanges,
    linesAdded,
    linesRemoved,
    newNotes,
  };
}
