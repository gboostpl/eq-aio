import { breedingSchema, leadSchema, leaseSchema, pedigreeSchema, saleLinkSchema, saleSchema, saleStatusSchema, transferSchema } from '@eq/contracts';
import type { FastifyInstance } from 'fastify';
import { createHash, randomBytes } from 'node:crypto';
import { db } from '../db';
import { audit, horseAccess, userNames } from '../lib/access';
import { conflict, forbidden, notFound, route } from '../lib/http';
import { notify } from '../lib/notify';
import { loadFile, signToken, verifyToken } from '../lib/storage';
import { localDate } from '../lib/time';

const sha = (token: string) => createHash('sha256').update(token).digest('hex');
const current = () => ({ OR: [{ endsAt: null }, { endsAt: { gt: new Date() } }] });

async function requireOwner(userId: string, horseId: string) {
  const access = await horseAccess(userId, horseId);
  if (!access) throw notFound();
  if (access.relationship !== 'OWNER') throw forbidden();
}

/** Rodowód do 4 pokoleń: powiązane kartoteki albo przodkowie wpisani ręcznie. */
export async function pedigree(horseId: string, depth = 3, prefix = ''): Promise<{ path: string; name: string; horseId: string | null }[]> {
  const nodes = await db.pedigreeNode.findMany({ where: { horseId } });
  const out: { path: string; name: string; horseId: string | null }[] = [];
  for (const node of nodes) {
    const path = prefix + node.path;
    if (path.length > 4) continue;
    out.push({ path, name: node.name, horseId: node.parentHorseId });
    if (node.parentHorseId && depth > 0) out.push(...(await pedigree(node.parentHorseId, depth - 1, path)));
  }
  return out;
}

export function ownershipRoutes(app: FastifyInstance) {
  route(app, 'GET', '/v1/ownership', {}, async ({ user }) => {
    const relations = await db.horseRelationship.findMany({ where: { userId: user.id, ...current() }, include: { horse: true } });
    const owned = relations.filter((r) => r.kind === 'OWNER' || r.kind === 'CO_OWNER');
    const email = user.email.toLowerCase();
    const [sales, transfers, leases, documents] = await Promise.all([
      db.saleListing.findMany({ where: { sellerId: user.id }, include: { leads: true, links: { where: { revokedAt: null, expiresAt: { gt: new Date() } } } }, orderBy: { createdAt: 'desc' } }),
      db.ownershipTransfer.findMany({ where: { OR: [{ fromUserId: user.id }, { toEmail: email }] }, orderBy: { createdAt: 'desc' }, take: 50 }),
      db.lease.findMany({ where: { OR: [{ ownerId: user.id }, { lesseeId: user.id }, { lesseeEmail: email, status: 'PROPOSED' }] }, orderBy: { createdAt: 'desc' } }),
      db.document.findMany({ where: { horseId: { in: owned.map((r) => r.horseId) }, deletedAt: null, organizationId: null } }),
    ]);
    const horses = await db.horse.findMany({ where: { id: { in: [...sales, ...transfers, ...leases].map((x) => x.horseId) } } });
    const files = await db.document.findMany({ where: { refKey: { in: [...sales.map((s) => `sale:${s.id}`), ...leases.map((l) => `lease:${l.id}`)] }, deletedAt: null } });
    const horseName = (id: string) => horses.find((h) => h.id === id)?.name ?? owned.find((r) => r.horseId === id)?.horse.name ?? '—';
    const name = await userNames([...transfers.map((t) => t.fromUserId), ...leases.flatMap((l) => [l.ownerId, l.lesseeId])]);
    const docs = (key: string) => files.filter((d) => d.refKey === key).map((d) => ({ id: d.id, title: d.fileName }));
    return {
      me: user.id,
      horses: owned.filter((r) => r.kind === 'OWNER').map((r) => ({ id: r.horseId, name: r.horse.name, sex: r.horse.sex, documents: documents.filter((d) => d.horseId === r.horseId).map((d) => ({ id: d.id, title: d.title })) })),
      sales: sales.map((s) => ({ ...s, horse: horseName(s.horseId), documents: docs(`sale:${s.id}`), links: s.links.map((l) => ({ id: l.id, expiresAt: l.expiresAt, fields: l.fields })) })),
      transfers: transfers.map((t) => ({ id: t.id, horse: horseName(t.horseId), toEmail: t.toEmail, from: name(t.fromUserId), status: t.status, categories: t.categories, incoming: t.toEmail === email && t.fromUserId !== user.id, createdAt: t.createdAt })),
      leases: leases.map((l) => ({ ...l, horse: horseName(l.horseId), owner: name(l.ownerId), lessee: l.lesseeId ? name(l.lesseeId) : l.lesseeEmail, incoming: l.ownerId !== user.id, documents: docs(`lease:${l.id}`) })),
    };
  });

  // ---- hodowla i rodowód
  route(app, 'GET', '/v1/horses/:id/breeding', {}, async ({ user, params }) => {
    const access = await horseAccess(user.id, params.id!);
    if (!access?.read.has('BASIC')) throw notFound();
    const health = access.read.has('HEALTH');
    const [records, expenses, horse] = await Promise.all([
      health ? db.breedingRecord.findMany({ where: { OR: [{ mareId: params.id }, { sireId: params.id }], sealed: false }, orderBy: { date: 'desc' } }) : [],
      db.personalExpense.findMany({ where: { refKey: `breeding:${params.id}`, memberIds: { has: user.id } } }),
      db.horse.findUniqueOrThrow({ where: { id: params.id } }),
    ]);
    const tree = await pedigree(params.id!);
    const offspring = await db.pedigreeNode.findMany({ where: { parentHorseId: params.id, path: { in: ['S', 'D'] } } });
    const names = await db.horse.findMany({ where: { id: { in: offspring.map((o) => o.horseId) } }, select: { id: true, name: true } });
    return { horse: { id: horse.id, name: horse.name, sex: horse.sex }, pedigree: tree, offspring: names, records, canEdit: access.isOwner, costGrosze: expenses.reduce((s, e) => s + e.amountGrosze, 0) };
  });
  route(app, 'PUT', '/v1/horses/:id/pedigree', { body: pedigreeSchema }, async ({ user, params, body }) => {
    const horseId = params.id!;
    const access = await horseAccess(user.id, horseId);
    if (!access) throw notFound();
    if (!access.isOwner) throw forbidden();
    let name = body.name ?? '';
    if (body.parentHorseId) {
      // Powiązać można tylko kartotekę, którą sam widzę.
      if (body.parentHorseId === horseId || !(await horseAccess(user.id, body.parentHorseId))) throw notFound();
      if ((await pedigree(body.parentHorseId)).some((n) => n.horseId === horseId)) throw conflict('PEDIGREE_CYCLE');
      name = (await db.horse.findUniqueOrThrow({ where: { id: body.parentHorseId } })).name;
    }
    const key = { horseId, path: body.path };
    if (!name) await db.pedigreeNode.deleteMany({ where: key });
    else await db.pedigreeNode.upsert({ where: { horseId_path: key }, create: { ...key, name, parentHorseId: body.parentHorseId }, update: { name, parentHorseId: body.parentHorseId } });
  });
  route(app, 'POST', '/v1/horses/:id/breeding', { body: breedingSchema }, async ({ user, params, body }) => {
    const mareId = params.id!;
    const access = await horseAccess(user.id, mareId);
    if (!access) throw notFound();
    if (!access.isOwner) throw forbidden();
    const mare = await db.horse.findUniqueOrThrow({ where: { id: mareId } });
    if (mare.sex !== 'MARE') throw conflict('NOT_A_MARE');
    if (body.sireId && !(await horseAccess(user.id, body.sireId))) throw notFound();
    const { foalName, ...data } = body;
    await db.$transaction(async (tx) => {
      let foalId: string | null = null;
      if (body.kind === 'FOALING' && foalName) {
        const people = await tx.horseRelationship.findMany({ where: { horseId: mareId, kind: { in: ['OWNER', 'CO_OWNER'] }, ...current() } });
        const foal = await tx.horse.create({ data: { name: foalName, birthDate: body.date, createdById: user.id, people: { create: people.map((p) => ({ userId: p.userId, kind: p.kind })) } } });
        foalId = foal.id;
        await tx.pedigreeNode.create({ data: { horseId: foal.id, path: 'D', parentHorseId: mareId, name: mare.name } });
        const sire = body.sireId ? (await tx.horse.findUniqueOrThrow({ where: { id: body.sireId } })).name : body.sireName;
        if (sire) await tx.pedigreeNode.create({ data: { horseId: foal.id, path: 'S', parentHorseId: body.sireId, name: sire } });
      }
      await tx.breedingRecord.create({ data: { ...data, mareId, foalId, createdById: user.id } });
    });
  });

  // ---- sprzedaż (prywatnie, bez portalu ogłoszeń)
  route(app, 'POST', '/v1/sales', { body: saleSchema }, async ({ user, body }) => {
    await requireOwner(user.id, body.horseId);
    await db.saleListing.create({ data: { horseId: body.horseId, description: body.description, priceGrosze: body.price, sellerId: user.id } });
  });
  async function mySale(userId: string, id: string) {
    const sale = await db.saleListing.findFirst({ where: { id, sellerId: userId } });
    if (!sale) throw notFound();
    await requireOwner(userId, sale.horseId);
    return sale;
  }
  route(app, 'PUT', '/v1/sales/:id', { body: saleStatusSchema }, async ({ user, params, body }) => {
    await mySale(user.id, params.id!);
    await db.saleListing.update({ where: { id: params.id }, data: body });
    if (body.status === 'SOLD' || body.status === 'CLOSED') await db.saleLink.updateMany({ where: { listingId: params.id, revokedAt: null }, data: { revokedAt: new Date() } });
  });
  route(app, 'POST', '/v1/sales/:id/leads', { body: leadSchema }, async ({ user, params, body }) => {
    await mySale(user.id, params.id!);
    const { note, ...data } = body;
    await db.saleLead.create({ data: { ...data, listingId: params.id!, history: [`${localDate()}: ${note ?? data.stage}`] } });
  });
  route(app, 'PUT', '/v1/sale-leads/:id', { body: leadSchema }, async ({ user, params, body }) => {
    const lead = await db.saleLead.findFirst({ where: { id: params.id, listing: { sellerId: user.id } } });
    if (!lead) throw notFound();
    const { note, ...data } = body;
    await db.saleLead.update({ where: { id: lead.id }, data: { ...data, history: note || data.stage !== lead.stage ? [...lead.history, `${localDate()}: ${note ?? data.stage}`] : lead.history } });
  });
  route(app, 'POST', '/v1/sales/:id/links', { body: saleLinkSchema }, async ({ user, params, body }) => {
    const sale = await mySale(user.id, params.id!);
    const allowed = await db.document.count({
      where: { id: { in: body.documentIds }, deletedAt: null, OR: [{ horseId: sale.horseId, organizationId: null, sealed: false }, { refKey: `sale:${sale.id}` }] },
    });
    if (allowed !== new Set(body.documentIds).size) throw notFound();
    const token = randomBytes(32).toString('base64url');
    await db.saleLink.create({ data: { listingId: sale.id, tokenHash: sha(token), fields: body.fields, documentIds: body.documentIds, expiresAt: new Date(Date.now() + body.days * 86_400_000) } });
    return { path: `/sale/${token}` };
  });
  route(app, 'DELETE', '/v1/sale-links/:id', {}, async ({ user, params }) => {
    const { count } = await db.saleLink.updateMany({ where: { id: params.id, listing: { sellerId: user.id }, revokedAt: null }, data: { revokedAt: new Date() } });
    if (!count) throw notFound();
  });

  const activeLink = (token: string) =>
    db.saleLink.findFirst({ where: { tokenHash: sha(token), revokedAt: null, expiresAt: { gt: new Date() } }, include: { listing: true } });
  app.get<{ Params: { token: string } }>('/v1/public/sale/:token', async (request, reply) => {
    reply.header('cache-control', 'no-store');
    const link = await activeLink(request.params.token);
    if (!link) return reply.code(404).send({ code: 'NOT_FOUND' });
    const horse = await db.horse.findUniqueOrThrow({ where: { id: link.listing.horseId } });
    const show = (f: string) => link.fields.includes(f);
    const documents = await db.document.findMany({ where: { id: { in: link.documentIds }, deletedAt: null } });
    return {
      horse: {
        name: show('name') ? horse.name : null,
        breed: show('breed') ? horse.breed : null,
        sex: show('sex') ? horse.sex : null,
        birthDate: show('birthDate') ? horse.birthDate : null,
        color: show('color') ? horse.color : null,
        heightCm: show('heightCm') ? horse.heightCm : null,
        ueln: show('ueln') ? horse.ueln : null,
      },
      priceGrosze: show('price') ? link.listing.priceGrosze : null,
      description: show('description') ? link.listing.description : null,
      pedigree: show('pedigree') ? (await pedigree(horse.id)).map((n) => ({ path: n.path, name: n.name })) : [],
      results: show('results')
        ? (await db.competitionEntry.findMany({ where: { horseId: horse.id, status: 'DONE' }, include: { competition: true } })).map((e) => ({ date: e.competition.startDate, name: e.competition.name, className: e.className, place: e.place }))
        : [],
      documents: documents.map((d) => ({ title: d.fileName, mime: d.mime, url: `/v1/public/sale-files/${signToken({ link: link.id, doc: d.id }, 600)}` })),
      expiresAt: link.expiresAt,
    };
  });
  app.get<{ Params: { token: string } }>('/v1/public/sale-files/:token', async (request, reply) => {
    const data = verifyToken<{ link: string; doc: string }>(request.params.token);
    const link = data && (await db.saleLink.findFirst({ where: { id: data.link, revokedAt: null, expiresAt: { gt: new Date() } } }));
    const doc = data && link?.documentIds.includes(data.doc) ? await db.document.findUnique({ where: { id: data.doc } }) : null;
    if (!doc || doc.deletedAt) return reply.code(404).send({ code: 'NOT_FOUND' });
    return reply.type(doc.mime).header('cache-control', 'private, no-store').header('cross-origin-resource-policy', 'cross-origin').header('content-security-policy', "default-src 'none'; frame-ancestors 'none'").send(await loadFile(doc.storageKey));
  });

  // ---- zmiana właściciela
  route(app, 'POST', '/v1/transfers', { body: transferSchema }, async ({ user, body }) => {
    await requireOwner(user.id, body.horseId);
    if (body.toEmail === user.email.toLowerCase()) throw conflict('BAD_SHARES');
    if (await db.ownershipTransfer.count({ where: { horseId: body.horseId, status: 'PENDING' } })) throw conflict('TRANSFER_PENDING');
    const transfer = await db.ownershipTransfer.create({ data: { ...body, fromUserId: user.id } });
    const account = await db.user.findUnique({ where: { email: body.toEmail } });
    await notify([account?.id], { title: 'Przekazanie kartoteki konia', body: 'Czeka na Twoją akceptację', link: '/ownership', key: `transfer:${transfer.id}` });
    await audit(user.id, 'TRANSFER_STARTED', { horseId: body.horseId });
  });
  route(app, 'POST', '/v1/transfers/:id/cancel', {}, async ({ user, params }) => {
    const { count } = await db.ownershipTransfer.updateMany({ where: { id: params.id, fromUserId: user.id, status: 'PENDING' }, data: { status: 'CANCELLED', decidedAt: new Date() } });
    if (!count) throw notFound();
  });
  route(app, 'POST', '/v1/transfers/:id/decline', {}, async ({ user, params }) => {
    const { count } = await db.ownershipTransfer.updateMany({ where: { id: params.id, toEmail: user.email.toLowerCase(), status: 'PENDING' }, data: { status: 'DECLINED', decidedAt: new Date() } });
    if (!count) throw notFound();
  });
  route(app, 'POST', '/v1/transfers/:id/accept', {}, async ({ user, params }) => {
    const transfer = await db.ownershipTransfer.findFirst({ where: { id: params.id, toEmail: user.email.toLowerCase(), status: 'PENDING' } });
    if (!transfer) throw notFound();
    await requireOwner(transfer.fromUserId, transfer.horseId); // nadający nadal jest właścicielem
    const { horseId } = transfer;
    const keep = transfer.categories;
    await db.$transaction(async (tx) => {
      const { count } = await tx.ownershipTransfer.updateMany({ where: { id: transfer.id, status: 'PENDING' }, data: { status: 'ACCEPTED', toUserId: user.id, decidedAt: new Date() } });
      if (!count) throw conflict('ALREADY_DONE');
      // Nic nie usuwamy: nieprzekazane i prywatne zapisy są zamykane przed nową stroną.
      await tx.horseEvent.updateMany({ where: { horseId, OR: [{ isPrivate: true }, { category: { notIn: keep } }] }, data: { sealed: true } });
      if (!keep.includes('HEALTH')) await tx.healthRecord.updateMany({ where: { horseId }, data: { sealed: true } });
      else await tx.healthRecord.updateMany({ where: { horseId, isPrivate: true }, data: { sealed: true } });
      await tx.document.updateMany({ where: { horseId, id: { notIn: transfer.documentIds } }, data: { sealed: true } });
      await tx.document.updateMany({ where: { horseId, id: { in: transfer.documentIds } }, data: { isPrivate: false } });
      if (!keep.includes('TRAINING')) await tx.trainingSession.updateMany({ where: { horseId }, data: { sealed: true } });
      await tx.breedingRecord.updateMany({ where: { mareId: horseId, ...(keep.includes('HEALTH') ? { id: '' } : {}) }, data: { sealed: true } });
      await tx.horse.update({ where: { id: horseId }, data: { privateNotes: null } });
      // Relacje i udostępnienia osób wygasają; pobyt i rozliczenia w stajni zostają.
      await tx.horseRelationship.updateMany({ where: { horseId, ...current() }, data: { endsAt: new Date() } });
      await tx.sharingGrant.updateMany({ where: { horseId, userId: { not: null }, revokedAt: null }, data: { revokedAt: new Date() } });
      await tx.pair.updateMany({ where: { horseId }, data: { status: 'ENDED' } });
      await tx.lease.updateMany({ where: { horseId, status: { in: ['ACTIVE', 'PROPOSED'] } }, data: { status: 'ENDED', endsOn: localDate() } });
      await tx.shareRule.deleteMany({ where: { horseId } });
      await tx.saleLink.updateMany({ where: { listing: { horseId }, revokedAt: null }, data: { revokedAt: new Date() } });
      await tx.saleListing.updateMany({ where: { horseId, status: { in: ['OPEN', 'NEGOTIATION'] } }, data: { status: 'SOLD' } });
      await tx.horseRelationship.create({ data: { horseId, userId: user.id, kind: 'OWNER' } });
    });
    await audit(user.id, 'OWNERSHIP_TRANSFERRED', { horseId });
    await notify([transfer.fromUserId], { title: 'Kartoteka przekazana', body: '', link: '/ownership', key: `transfer-done:${transfer.id}` });
  });

  // ---- dzierżawa i współdzierżawa
  route(app, 'POST', '/v1/leases', { body: leaseSchema }, async ({ user, body }) => {
    await requireOwner(user.id, body.horseId);
    if (body.lesseeEmail === user.email.toLowerCase()) throw conflict('BAD_SHARES');
    const { fee, ...data } = body;
    const lease = await db.lease.create({ data: { ...data, feeGrosze: fee, ownerId: user.id } });
    const account = await db.user.findUnique({ where: { email: body.lesseeEmail } });
    await notify([account?.id], { title: 'Propozycja dzierżawy', body: 'Sprawdź warunki', link: '/ownership', key: `lease:${lease.id}` });
  });
  route(app, 'POST', '/v1/leases/:id/accept', {}, async ({ user, params }) => {
    const lease = await db.lease.findFirst({ where: { id: params.id, lesseeEmail: user.email.toLowerCase(), status: 'PROPOSED' } });
    if (!lease) throw notFound();
    await requireOwner(lease.ownerId, lease.horseId);
    await db.$transaction(async (tx) => {
      const { count } = await tx.lease.updateMany({ where: { id: lease.id, status: 'PROPOSED' }, data: { status: 'ACTIVE', lesseeId: user.id } });
      if (!count) throw conflict('ALREADY_DONE');
      await tx.horseRelationship.create({
        data: { horseId: lease.horseId, userId: user.id, kind: 'LESSEE', read: [...new Set(['BASIC', ...lease.read, ...lease.write])], write: lease.write, endsAt: lease.endsOn ? new Date(`${lease.endsOn}T23:59:59Z`) : null },
      });
      if (lease.feeGrosze > 0) {
        await tx.personalExpense.create({
          data: { userId: lease.ownerId, paidById: lease.ownerId, category: 'LEASE', description: 'Opłata za dzierżawę', amountGrosze: lease.feeGrosze, date: lease.startsOn, endsOn: lease.endsOn, repeat: 'MONTHLY', horseIds: [lease.horseId], shares: [{ userId: user.id, pct: 100 }], memberIds: [lease.ownerId, user.id], refKey: `lease:${lease.id}` },
        });
      }
    });
    await notify([lease.ownerId], { title: 'Dzierżawa zaakceptowana', body: '', link: '/ownership', key: `lease-ok:${lease.id}` });
  });
  route(app, 'POST', '/v1/leases/:id/end', {}, async ({ user, params }) => {
    const lease = await db.lease.findFirst({ where: { id: params.id, status: { in: ['ACTIVE', 'PROPOSED'] }, OR: [{ ownerId: user.id }, { lesseeId: user.id }, { lesseeEmail: user.email.toLowerCase() }] } });
    if (!lease) throw notFound();
    const today = localDate();
    await db.$transaction(async (tx) => {
      await tx.lease.update({ where: { id: lease.id }, data: { status: lease.status === 'PROPOSED' ? 'DECLINED' : 'ENDED', endsOn: lease.endsOn && lease.endsOn < today ? lease.endsOn : today } });
      if (lease.lesseeId) await tx.horseRelationship.updateMany({ where: { horseId: lease.horseId, userId: lease.lesseeId, kind: 'LESSEE', ...current() }, data: { endsAt: new Date() } });
      // Naliczone już opłaty zostają w historii.
      await tx.personalExpense.updateMany({ where: { refKey: `lease:${lease.id}` }, data: { endsOn: today } });
    });
  });
}
