import { format, parseISO } from 'date-fns';
import type { TripStop } from '@/types';

/**
 * Get current date in NZ timezone (Pacific/Auckland)
 */
export const getCurrentNZDate = (): Date => new Date(new Date().toLocaleString('en-US', { timeZone: 'Pacific/Auckland' }));

/**
 * Parse date string (YYYY-MM-DD) to Date object
 */
export const parseDate = (dateString: string): Date => new Date(dateString + 'T00:00:00');

/**
 * Format date to YYYY-MM-DD string
 */
export const formatDate = (date: Date): string => date.toISOString().split('T')[0];

/**
 * Check if a date is between two dates (inclusive)
 */
export const isDateBetween = (date: Date, startDate: Date, endDate: Date): boolean => date >= startDate && date <= endDate;

/**
 * Get the current stop based on today's date (NZ time)
 */
export const getCurrentStop = (stops: TripStop[]): TripStop | null => {
  const today = getCurrentNZDate();
  const todayString = formatDate(today);

  return (
    stops.find((stop) => {
      const fromDate = parseDate(stop.date.from);
      const toDate = parseDate(stop.date.to);
      const currentDate = parseDate(todayString);

      return isDateBetween(currentDate, fromDate, toDate);
    }) || null
  );
};

// YYYY-MM-DD strings sort lexicographically, so no Date (and no timezone) is involved.
// `today` is the trip-local date from useTripToday.
export const getStopTimeStatus = (stop: TripStop, today: string): 'past' | 'current' | 'upcoming' => {
  if (today < stop.date.from) {
    return 'upcoming';
  }
  if (today > stop.date.to) {
    return 'past';
  }
  return 'current';
};

/**
 * Calculate days until a stop starts
 */
export const getDaysUntilStop = (stop: TripStop): number => {
  const today = getCurrentNZDate();
  const todayString = formatDate(today);
  const currentDate = parseDate(todayString);
  const fromDate = parseDate(stop.date.from);

  const diffTime = fromDate.getTime() - currentDate.getTime();
  return Math.ceil(diffTime / (1000 * 60 * 60 * 24));
};

/**
 * Calculate days since a stop ended
 */
export const getDaysSinceStop = (stop: TripStop): number => {
  const today = getCurrentNZDate();
  const todayString = formatDate(today);
  const currentDate = parseDate(todayString);
  const toDate = parseDate(stop.date.to);

  const diffTime = currentDate.getTime() - toDate.getTime();
  return Math.ceil(diffTime / (1000 * 60 * 60 * 24));
};

export const formatDateRange = (startDate: string, endDate: string): string => {
  const start = parseISO(startDate);
  const end = parseISO(endDate);
  if (start.getFullYear() !== end.getFullYear()) {
    return `${format(start, 'd MMM yyyy')} - ${format(end, 'd MMM yyyy')}`;
  }
  if (start.getMonth() !== end.getMonth()) {
    return `${format(start, 'd MMM')} - ${format(end, 'd MMM yyyy')}`;
  }
  return `${format(start, 'd')} - ${format(end, 'd MMM yyyy')}`;
};
