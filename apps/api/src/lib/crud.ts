import type { OrgPermission } from '@eq/contracts';
import type { FastifyInstance } from 'fastify';
import type { z } from 'zod';
import { audit, requireOrg } from './access';
import { conflict, forbidden, notFound, route } from './http';

type Row = { id: string; organizationId: string };
type Model = {
  findMany: (args: never) => Promise<unknown[]>;
  create: (args: never) => Promise<Row>;
  updateMany: (args: never) => Promise<{ count: number }>;
  deleteMany: (args: never) => Promise<{ count: number }>;
};

/** Prosta kartoteka w obrębie organizacji: lista, dodanie, edycja, (opcjonalnie) usunięcie. */
export function crud<T>(
  app: FastifyInstance,
  options: {
    path: string;
    model: unknown;
    schema: z.ZodType<T>;
    write: OrgPermission;
    /** Kto czyta; puste = każdy członek poza klientami. */
    read?: OrgPermission[];
    data?: (body: T, organizationId: string, userId: string) => Promise<object> | object;
    orderBy?: object | object[];
    remove?: boolean;
  },
) {
  const model = options.model as Model;
  const base = `/v1/orgs/:id/${options.path}`;
  const canRead = async (userId: string, organizationId: string) => {
    const my = await requireOrg(userId, organizationId);
    if (options.read ? !options.read.some((p) => my.permissions.includes(p)) : my.role === 'CLIENT') {
      throw forbidden();
    }
  };
  const data = async (body: T, organizationId: string, userId: string) =>
    (options.data ? await options.data(body, organizationId, userId) : body) as object;
  const unique = (error: unknown): never => {
    if ((error as { code?: string }).code === 'P2002') throw conflict('NAME_TAKEN');
    throw error;
  };

  route(app, 'GET', base, {}, async ({ user, params }) => {
    await canRead(user.id, params.id!);
    return model.findMany({
      where: { organizationId: params.id },
      orderBy: options.orderBy,
      take: 500,
    } as never);
  });
  route(app, 'POST', base, { body: options.schema }, async ({ user, params, body }) => {
    await requireOrg(user.id, params.id!, options.write);
    const row = await model
      .create({ data: { ...(await data(body, params.id!, user.id)), organizationId: params.id } } as never)
      .catch(unique);
    return { id: row.id };
  });
  route(app, 'PUT', `${base}/:itemId`, { body: options.schema }, async ({ user, params, body }) => {
    await requireOrg(user.id, params.id!, options.write);
    const { count } = await model
      .updateMany({
        where: { id: params.itemId, organizationId: params.id },
        data: await data(body, params.id!, user.id),
      } as never)
      .catch(unique);
    if (!count) throw notFound();
    await audit(user.id, 'RECORD_UPDATED', { organizationId: params.id, detail: options.path });
  });
  if (options.remove) {
    route(app, 'DELETE', `${base}/:itemId`, {}, async ({ user, params }) => {
      await requireOrg(user.id, params.id!, options.write);
      const { count } = await model.deleteMany({
        where: { id: params.itemId, organizationId: params.id },
      } as never);
      if (!count) throw notFound();
      await audit(user.id, 'RECORD_DELETED', { organizationId: params.id, detail: options.path });
    });
  }
}
