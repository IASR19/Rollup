import { TrailEvent, trailOf } from './activity-trail';

const at = (min: number) => new Date(Date.UTC(2026, 11, 1, 12, min));
const ev = (over: Partial<TrailEvent>): TrailEvent => ({
  activity_id: 'a1',
  kind: 'STATE',
  action: null,
  revision: 0,
  reason: null,
  category: null,
  data: null,
  created_at: at(0),
  user_name: 'Projetista',
  user_role: 'PARTNER',
  ...over,
});

describe('trailOf', () => {
  const history: TrailEvent[] = [
    ev({ action: 'START', created_at: at(1) }),
    ev({ action: 'DELIVER', created_at: at(2) }),
    ev({ action: 'START_REVIEW', created_at: at(3), user_name: 'Ana', user_role: 'ADMIN' }),
    ev({
      action: 'REJECT',
      created_at: at(4),
      user_name: 'Ana',
      user_role: 'ADMIN',
      category: 'Desenho',
      reason: 'Cota errada',
    }),
    // Back in progress on REV01: the next delivery and the approval belong to it.
    ev({ action: 'DELIVER', revision: 1, created_at: at(5) }),
    ev({
      action: 'APPROVE',
      revision: 1,
      created_at: at(6),
      user_name: 'Bruno',
      user_role: 'ADMIN',
    }),
    ev({ action: 'AUTO', revision: 1, created_at: at(7), user_name: null, user_role: null }),
    ev({
      action: 'SEND_TO_CLIENT',
      revision: 1,
      created_at: at(8),
      user_name: 'Ana',
      user_role: 'ADMIN',
      data: { source: 'ADMIN_MOVE' },
    }),
  ];

  it('groups by revision, in time order, with who did each thing and why it was rejected', () => {
    const rounds = trailOf([...history].reverse(), new Map(), { partnerView: false });
    expect(rounds.map((r) => [r.revision, r.entries.map((e) => [e.kind, e.by])])).toEqual([
      [
        0,
        [
          ['STARTED', 'Projetista'],
          ['DELIVERED', 'Projetista'],
          ['REVIEW_STARTED', 'Ana'],
          ['REJECTED', 'Ana'],
        ],
      ],
      [
        1,
        [
          ['DELIVERED', 'Projetista'],
          ['APPROVED', 'Bruno'],
          ['SENT', 'Ana'],
        ],
      ],
    ]);
    expect(rounds[0].entries[3]).toMatchObject({ category: 'Desenho', reason: 'Cota errada' });
    expect(rounds[1].entries[2].byTeamMove).toBe(true);
  });

  it('names who uploaded the files only when someone else did', () => {
    const uploaders = new Map([
      [0, ['Projetista']],
      [1, ['Projetista', 'Ana']],
    ]);
    const rounds = trailOf(history, uploaders, { partnerView: false });
    expect(rounds[0].entries[1].uploadedBy).toEqual([]);
    expect(rounds[1].entries[0].uploadedBy).toEqual(['Projetista', 'Ana']);
  });

  it('an executor sees the team, not the internal names', () => {
    const rounds = trailOf(history, new Map([[1, ['Ana']]]), { partnerView: true });
    expect(rounds[0].entries.map((e) => e.by)).toEqual([
      'Projetista',
      'Projetista',
      'Equipe Rollup',
      'Equipe Rollup',
    ]);
    expect(rounds[1].entries[0].uploadedBy).toEqual([]);
  });

  it('keeps a manual release and leaves the release by the previous step out', () => {
    const rounds = trailOf(
      [
        ev({ kind: 'RELEASE', action: 'AUTO', user_name: null, user_role: null }),
        ev({ kind: 'RELEASE', action: 'MANUAL', user_name: 'Ana', user_role: 'ADMIN' }),
      ],
      new Map(),
      { partnerView: false },
    );
    expect(rounds).toEqual([
      { revision: 0, entries: [expect.objectContaining({ kind: 'RELEASED', by: 'Ana' })] },
    ]);
  });
});
