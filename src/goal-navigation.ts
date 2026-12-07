import { seoulYear } from '../shared/catalog';
import type { Bootstrap } from '../shared/types';
import { json, owner, request } from './client';

export function dashboardYear(boot: Bootstrap) {
  const current = seoulYear();
  return boot.settings.focusYear ?? boot.goalYears.find(year => year >= current) ?? boot.goalYears.at(-1) ?? current;
}

export function rememberGoalYear(year: number) {
  return request(owner + '/settings/year', json('PUT', { year }));
}
