import request from 'supertest';
import { CleanupController } from 'src/controllers/cleanup.controller.js';
import { CleanupService } from 'src/services/cleanup.service.js';
import { factory } from 'test/small.factory.js';
import { ControllerContext, controllerSetup, mockBaseService } from 'test/utils.js';

describe(CleanupController.name, () => {
  let ctx: ControllerContext;
  const service = mockBaseService(CleanupService);

  beforeAll(async () => {
    ctx = await controllerSetup(CleanupController, [{ provide: CleanupService, useValue: service }]);
    return () => ctx.close();
  });

  beforeEach(() => {
    service.resetAllMocks();
    ctx.reset();
  });

  describe('GET /cleanup/scopes', () => {
    it('should be an authenticated route', async () => {
      await request(ctx.getHttpServer()).get('/cleanup/scopes');
      expect(ctx.authenticate).toHaveBeenCalled();
    });
  });

  describe('GET /cleanup/deck', () => {
    it('should require a valid scope type', async () => {
      const { status } = await request(ctx.getHttpServer()).get('/cleanup/deck').query({ type: 'nope' });
      expect(status).toBe(400);
      expect(service.getDeck).not.toHaveBeenCalled();
    });

    it('should require a value for day scopes', async () => {
      const { status, body } = await request(ctx.getHttpServer()).get('/cleanup/deck').query({ type: 'day' });
      expect(status).toBe(400);
      expect(body).toEqual(
        factory.responses.validationError([{ path: ['value'], message: 'value is required for day and month scopes' }]),
      );
    });

    it('should reject a malformed date', async () => {
      const { status } = await request(ctx.getHttpServer())
        .get('/cleanup/deck')
        .query({ type: 'month', value: '2024-13-45' });
      expect(status).toBe(400);
    });

    it('should cap the limit', async () => {
      const { status } = await request(ctx.getHttpServer()).get('/cleanup/deck').query({ type: 'video', limit: 500 });
      expect(status).toBe(400);
    });

    it('should default the limit to 20', async () => {
      service.getDeck.mockResolvedValue({ cards: [], nextCursor: null });
      const { status } = await request(ctx.getHttpServer()).get('/cleanup/deck').query({ type: 'video' });
      expect(status).toBe(200);
      expect(service.getDeck).toHaveBeenCalledWith(undefined, expect.objectContaining({ type: 'video', limit: 20 }));
    });
  });

  for (const [method, path] of [
    ['put', '/cleanup/keep'],
    ['delete', '/cleanup/keep'],
    ['put', '/cleanup/queue'],
    ['delete', '/cleanup/queue'],
  ] as const) {
    describe(`${method.toUpperCase()} ${path}`, () => {
      it('should require valid asset ids', async () => {
        const { status, body } = await request(ctx.getHttpServer())
          [method](path)
          .send({ ids: ['invalid'] });
        expect(status).toBe(400);
        expect(body).toEqual(factory.responses.validationError([{ path: ['ids', 0], message: 'Invalid UUID' }]));
      });
    });
  }

  describe('GET /cleanup/queue', () => {
    it('should reject an unknown status', async () => {
      const { status } = await request(ctx.getHttpServer()).get('/cleanup/queue').query({ status: 'done' });
      expect(status).toBe(400);
    });
  });

  describe('POST /cleanup/queue/results', () => {
    it('should require at least one result', async () => {
      const { status } = await request(ctx.getHttpServer()).post('/cleanup/queue/results').send({ results: [] });
      expect(status).toBe(400);
      expect(service.reportResults).not.toHaveBeenCalled();
    });

    it('should require a success flag', async () => {
      const { status } = await request(ctx.getHttpServer())
        .post('/cleanup/queue/results')
        .send({ results: [{ assetId: '8b6d1e2a-1a3c-4c6e-9f1b-2d3c4b5a6f70' }] });
      expect(status).toBe(400);
    });
  });

  describe('POST /cleanup/run', () => {
    it('should require admin', async () => {
      await request(ctx.getHttpServer()).post('/cleanup/run');
      expect(ctx.authenticate).toHaveBeenCalledWith(
        expect.objectContaining({ metadata: expect.objectContaining({ adminRoute: true }) }),
      );
    });

    it('should reject an empty or invalid id list', async () => {
      for (const ids of [[], ['not-a-uuid']]) {
        const { status } = await request(ctx.getHttpServer()).post('/cleanup/run').send({ ids });
        expect(status).toBe(400);
      }
    });
  });
});
