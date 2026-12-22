import { useEffect, useState } from "react";
import { familyDay } from "../utils/familyTime.js";

/**
 * The current time, refreshed whenever the family-local day (US Eastern)
 * rolls over. A kiosk left open overnight re-renders at midnight, so daily
 * chores come back without anyone touching the screen.
 *
 * Checks once a minute; only re-renders when the day actually changes.
 */
export function useFamilyNow(checkEveryMs = 60_000): Date {
  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    const id = setInterval(() => {
      const current = new Date();
      setNow((prev) => (familyDay(prev) === familyDay(current) ? prev : current));
    }, checkEveryMs);
    return () => clearInterval(id);
  }, [checkEveryMs]);

  return now;
}
