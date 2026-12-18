import { ActivityState } from '../pipeline/pipeline.rules';
import { boardJoinSql, INTERNAL_OF_STATE, internalOf, rankOf } from './pmo-board';

describe('pmo status interno (board)', () => {
  it('maps every board state, in the order of the work', () => {
    const order = [
      ActivityState.BLOCKED,
      ActivityState.ON_HOLD,
      ActivityState.TODO,
      ActivityState.PENDING,
      ActivityState.IN_PROGRESS,
      ActivityState.DELIVERED,
      ActivityState.IN_REVIEW,
      ActivityState.APPROVED,
      ActivityState.SENT_TO_CLIENT,
      ActivityState.CLIENT_APPROVED,
    ].map((s) => rankOf(INTERNAL_OF_STATE[s]));
    expect(order).toEqual([...order].sort((a, b) => a - b));
    expect(Object.keys(INTERNAL_OF_STATE).sort()).toEqual(Object.values(ActivityState).sort());
  });

  it('groups review states and treats done before Rollup as done', () => {
    expect(INTERNAL_OF_STATE[ActivityState.DELIVERED]).toBe('REVIEW');
    expect(INTERNAL_OF_STATE[ActivityState.IN_REVIEW]).toBe('REVIEW');
    expect(INTERNAL_OF_STATE[ActivityState.PRE_COMPLETED]).toBe('DONE');
    expect(INTERNAL_OF_STATE[ActivityState.SENT_TO_CLIENT]).toBe('CLIENT');
  });

  it('a real card beats "não se aplica" when the PMTS is in more than one project', () => {
    expect(rankOf('NOT_APPLICABLE')).toBeLessThan(rankOf('TO_RELEASE'));
  });

  it('reads the rank back, null when there is no card', () => {
    expect(internalOf(null)).toBeNull();
    expect(internalOf(undefined)).toBeNull();
    expect(internalOf(rankOf('CLIENT'))).toBe('CLIENT');
    expect(internalOf(99)).toBeNull();
  });

  it('builds one rank column per document', () => {
    const sql = boardJoinSql();
    expect(sql).toContain('AS wr_rank');
    expect(sql).toContain('AS ppi_rank');
    expect(sql).toContain('AS boq_rank');
    expect(sql).toContain(`'PRE-SOLUCAO', 'PPI', 'BOQ'`);
  });

  it("with a project, prefers that project's card and falls back to any project", () => {
    expect(boardJoinSql()).not.toContain('a.project_id =');
    const sql = boardJoinSql('$1');
    expect(sql).toContain(`COALESCE(MAX(CASE a.state`);
    expect(sql.match(/a\.project_id = \$1/g)).toHaveLength(3);
  });
});
