import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';

/** Standard class merge: later Tailwind classes win, no specificity fights. */
export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}
