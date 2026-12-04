import { describe, expect, it } from 'vitest';

import { filterFeedback, readFeedback, stars } from './feedback';

const answer = {
  summary: { average: 4.3, ratings: 3, open_complaints: 1, total: 4, by_staff: [{ staff_id: 's1', name: 'Asha', average: 4.5, ratings: 2 }] },
  feedback: [
    { id: 1, kind: 'review', rating: 5, message: 'Nimependa sana', client: 'Neema', client_phone: '0711000001', staff_id: 's1', staff_name: 'Asha', staff_phone: '0711000009', status: 'new', resolution: null, source: 'link', at: '2026-12-03 18:00' },
    { id: 2, kind: 'complaint', rating: 2, message: 'Nilisubiri sana', client: 'Rehema', client_phone: '', staff_id: null, staff_name: null, staff_phone: null, status: 'new', resolution: null, source: 'link', at: '2026-12-03 19:00' },
    { id: 3, kind: 'complaint', rating: null, message: 'Rangi', client: 'Zawadi', status: 'resolved', resolution: 'Tumempigia', at: '2026-12-02 10:00' },
    { id: 4, kind: 'review', rating: 4, message: '', client: '', status: 'new', at: '2026-12-01 09:00' },
  ],
};

describe('client feedback page', () => {
  it('reads the summary, each stylist and each piece of feedback (anything may be missing)', () => {
    const v = readFeedback(answer);
    expect(v).toMatchObject({ average: 4.3, ratings: 3, openComplaints: 1, total: 4 });
    expect(v.byStaff[0]).toEqual({ staffId: 's1', name: 'Asha', average: 4.5, ratings: 2 });
    expect(v.items[0]).toMatchObject({ id: 1, kind: 'review', rating: 5, client: 'Neema', clientPhone: '0711000001', staffName: 'Asha', staffPhone: '0711000009', status: 'new' });
    expect(v.items[1]).toMatchObject({ kind: 'complaint', staffName: '', staffPhone: '' });
    expect(v.items[2]).toMatchObject({ rating: null, status: 'resolved', resolution: 'Tumempigia' });
    const empty = readFeedback({});
    expect(empty).toMatchObject({ average: null, ratings: 0, openComplaints: 0, total: 0, byStaff: [], items: [] });
  });

  it('filters: open complaints, all complaints, reviews, resolved', () => {
    const items = readFeedback(answer).items;
    expect(filterFeedback(items, 'all').map((i) => i.id)).toEqual([1, 2, 3, 4]);
    expect(filterFeedback(items, 'open').map((i) => i.id)).toEqual([2]);
    expect(filterFeedback(items, 'complaints').map((i) => i.id)).toEqual([2, 3]);
    expect(filterFeedback(items, 'reviews').map((i) => i.id)).toEqual([1, 4]);
    expect(filterFeedback(items, 'resolved').map((i) => i.id)).toEqual([3]);
  });

  it('shows a rating as five stars, filled up to it', () => {
    expect(stars(4)).toBe('★★★★☆');
    expect(stars(5)).toBe('★★★★★');
    expect(stars(null)).toBe('');
  });
});
