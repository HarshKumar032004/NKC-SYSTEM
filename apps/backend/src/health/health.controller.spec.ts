import { HealthController } from './health.controller';

describe('HealthController', () => {
  const mockPrismaHealthy = {
    $queryRaw: async () => [{ '?column?': 1 }],
  } as any;
  const mockRedisHealthy = {
    ping: async () => 'PONG',
  } as any;

  it('should return 200 and healthy status on live probe', () => {
    const controller = new HealthController(mockPrismaHealthy, mockRedisHealthy);
    const res = controller.live();
    expect(res.status).toBe('ok');
    expect(res.service).toBe('nkc-backend');
    expect(typeof res.uptimeSeconds).toBe('number');
  });

  it('should return 200 and legacy health response on check', () => {
    const controller = new HealthController(mockPrismaHealthy, mockRedisHealthy);
    const res = controller.check();
    expect(res.status).toBe('ok');
    expect(res.service).toBe('nkc-backend');
  });

  it('should return 200 with both dependencies up when healthy', async () => {
    const mockReply = {
      statusCode: 200,
      status(code: number) {
        this.statusCode = code;
        return this;
      },
    } as any;

    const controller = new HealthController(mockPrismaHealthy, mockRedisHealthy);
    const res = await controller.ready(mockReply);

    expect(mockReply.statusCode).toBe(200);
    expect(res.status).toBe('ok');
    expect(res.checks.database.status).toBe('up');
    expect(res.checks.redis.status).toBe('up');
  });

  it('should return 503 when PostgreSQL probe fails', async () => {
    const mockPrismaFailing = {
      $queryRaw: async () => {
        throw new Error('DB connection refused');
      },
    } as any;
    const mockReply = {
      statusCode: 200,
      status(code: number) {
        this.statusCode = code;
        return this;
      },
    } as any;

    const controller = new HealthController(mockPrismaFailing, mockRedisHealthy);
    const res = await controller.ready(mockReply);

    expect(mockReply.statusCode).toBe(503);
    expect(res.status).toBe('error');
    expect(res.checks.database.status).toBe('down');
    expect(res.checks.database.error).toBe('DB connection refused');
    expect(res.checks.redis.status).toBe('up');
  });

  it('should return 503 when Redis probe fails', async () => {
    const mockRedisFailing = {
      ping: async () => {
        throw new Error('Redis ECONNREFUSED');
      },
    } as any;
    const mockReply = {
      statusCode: 200,
      status(code: number) {
        this.statusCode = code;
        return this;
      },
    } as any;

    const controller = new HealthController(mockPrismaHealthy, mockRedisFailing);
    const res = await controller.ready(mockReply);

    expect(mockReply.statusCode).toBe(503);
    expect(res.status).toBe('error');
    expect(res.checks.redis.status).toBe('down');
    expect(res.checks.redis.error).toBe('Redis ECONNREFUSED');
    expect(res.checks.database.status).toBe('up');
  });

  it('should return 503 when dependency probe times out after 2000ms', async () => {
    const mockPrismaTimeout = {
      $queryRaw: () => new Promise((resolve) => setTimeout(resolve, 3000)),
    } as any;
    const mockReply = {
      statusCode: 200,
      status(code: number) {
        this.statusCode = code;
        return this;
      },
    } as any;

    const controller = new HealthController(mockPrismaTimeout, mockRedisHealthy);
    const res = await controller.ready(mockReply);

    expect(mockReply.statusCode).toBe(503);
    expect(res.status).toBe('error');
    expect(res.checks.database.status).toBe('down');
    expect(res.checks.database.error).toContain('timed out after 2000ms');
  });
});
