import { Logger } from '@nestjs/common';

import { WorkerDbLogger } from './db-logger';

describe('WorkerDbLogger', () => {
  afterEach(() => jest.restoreAllMocks());

  it('logs a failed query without its parameters nor the driver message', () => {
    const error = jest.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    const err = Object.assign(new Error('value "Placa UBBPg2 do cliente" is too long'), {
      code: '22001',
    });
    new WorkerDbLogger().logQueryError(
      err,
      `UPDATE ai_reviews
          SET summary = $3
        WHERE id = $1`,
    );
    expect(error).toHaveBeenCalledTimes(1);
    const line = String(error.mock.calls[0][0]);
    expect(line).toBe(
      'query failed (SQLSTATE 22001): UPDATE ai_reviews SET summary = $3 WHERE id = $1',
    );
    expect(line).not.toContain('UBBPg2');
  });

  it('never logs the queries themselves', () => {
    const log = jest.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
    const error = jest.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    const logger = new WorkerDbLogger();
    logger.logQuery();
    logger.logQuerySlow();
    logger.log('info', 'x');
    expect(log).not.toHaveBeenCalled();
    expect(error).not.toHaveBeenCalled();
  });
});
