import {
  batchStatuses,
  countSchema,
  moveSchema,
  moveTypes,
  offerSchema,
  productCategories,
  productSchema,
  purchaseSchema,
  reservationSchema,
  supplierSchema,
  warehouseSchema,
  type Member,
} from '@eq/contracts';
import { t } from '@eq/i18n';
import { Redirect } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';
import { AiLinks } from '../../components/ai-links';
import { ActionButton, Chips, Empty, Expander, Form, Info, Item, label, Load, options, Page, Row, Table, type FieldSpec } from '../../components/kit';
import { dateTime, money, today } from '../../components/money';
import { Register } from '../../components/register';
import { Badge, Button, Card, Field, Notice, Progress, Sheet, Text } from '../../components/ui';
import { api, useApi } from '../../lib/api';
import { useAppContext } from '../../lib/context';
import { usePersisted } from '../../lib/layout';

type Product = {
  id: string; name: string; category: string; unit: string; units: { name: string; factor: number }[];
  min: number; target: number; safetyDays: number; leadDays: number; season: string; supplierId: string | null;
  ownerHorseId: string | null; priceGrosze: number | null; sellGrosze: number | null; active: boolean; stock: number; reserved: number;
  onOrder: number; stores: { warehouseId: string; qty: number }[]; daily: number; estimatedShare: number;
  dailyPerHorse: number | null; horses: number; daysLeft: number | null; depletion: string | null; low: boolean;
  suggested: number; batches: { id: string; code: string; expiresOn: string | null; status: string }[];
};
type Named = { id: string; name: string };
type Supplier = Named & { contact: string | null; terms: string | null; leadDays: number | null; active: boolean };
type Move = { id: string; type: string; product: string; unit: string; warehouse: string; horse: string | null; qty: number; estimated: boolean; reason: string | null; by: string; at: string };
type Purchase = { id: string; status: string; supplier: string; expectedOn: string | null; totalGrosze: number; lines: { product: string; unit: string; qty: number; priceGrosze: number | null }[] };

const zl = (grosze: number | null) => (grosze === null ? '' : (grosze / 100).toFixed(2));
const pick = (rows: Named[] | undefined) => rows?.map((r) => ({ value: r.id, label: r.name })) ?? [];

export default function Stock() {
  const { membership } = useAppContext();
  const [tab, setTab] = useState('overview');
  if (!membership) return <Redirect href="/" />;
  const id = membership.organizationId;
  const manage = membership.permissions.includes('stock.manage');
  const tabs = manage ? ['overview', 'moves', 'purchases', 'counts', 'suppliers', 'warehouses'] : ['overview'];
  return (
    <Page title={t('nav.stock')} width="wide" actions={<AiLinks show={['scan', 'analyze']} />}>
      <Chips tabs items={options('stock', tabs)} value={tab} onChange={setTab} />
      <Content key={id} id={id} tab={tab} manage={manage} />
    </Page>
  );
}

function Content({ id, tab, manage }: { id: string; tab: string; manage: boolean }) {
  const base = `/v1/orgs/${id}`;
  const stock = useApi<Product[]>(`${base}/stock`);
  const warehouses = useApi<Named[]>(`${base}/warehouses`);
  const suppliers = useApi<Supplier[]>(manage ? `${base}/suppliers` : null);
  const horses = useApi<Named[]>(`/v1/horses?organizationId=${id}`);
  const products = pick(stock.data);
  const productName = (productId: string) => products.find((p) => p.value === productId)?.label ?? '';

  if (tab === 'warehouses') {
    return (
      <Load query={warehouses}>
        {(rows) => (
          <Register path={`${base}/warehouses`} rows={rows} schema={warehouseSchema} fields={[{ name: 'name', label: t('stock.name') }]} addLabel={t('stock.addWarehouse')} empty={t('stock.needFirst')} title={(r) => r.name} />
        )}
      </Load>
    );
  }
  if (tab === 'suppliers') return <Suppliers base={base} suppliers={suppliers} products={products} productName={productName} />;
  if (tab === 'moves') return <Moves base={base} />;
  if (tab === 'purchases') return <Purchases base={base} suppliers={suppliers.data ?? []} products={products} warehouses={warehouses.data ?? []} />;
  if (tab === 'counts') return <Counts base={base} products={products} warehouses={warehouses.data ?? []} />;

  const productFields: FieldSpec[] = [
    { name: 'name', label: t('stock.name') },
    { name: 'category', label: t('stock.category'), type: 'select', options: options('enum.stockCategory', productCategories) },
    { name: 'unit', label: t('stock.unit'), placeholder: 'kg, l, szt.' },
    { name: 'units', label: t('stock.units'), hint: t('stock.unitsHint') },
    { name: 'min', label: t('stock.min'), type: 'number' },
    { name: 'target', label: t('stock.target'), type: 'number' },
    { name: 'safetyDays', label: t('stock.safetyDays'), type: 'number' },
    { name: 'leadDays', label: t('stock.leadDays'), type: 'number' },
    { name: 'season', label: t('stock.season'), hint: t('stock.seasonHint') },
    { name: 'supplierId', label: t('stock.supplier'), type: 'select', options: pick(suppliers.data) },
    { name: 'price', label: t('stock.price'), type: 'number' },
    { name: 'sellPrice', label: t('stock.sellPrice'), type: 'number', hint: t('stock.sellHint') },
    { name: 'ownerHorseId', label: t('stock.owner'), type: 'select', options: pick(horses.data), hint: t('stock.ownerHint') },
    { name: 'active', label: t('stock.active'), type: 'switch' },
  ];
  const values = (p: Product) => ({
    ...p,
    units: p.units.map((u) => `${u.name}=${u.factor}`).join('; '),
    price: zl(p.priceGrosze),
    sellPrice: zl(p.sellGrosze),
  });

  return (
    <Load query={stock}>
      {(rows) => (
        <Overview
          base={base}
          rows={rows}
          manage={manage}
          warehouses={warehouses.data}
          horses={horses.data ?? []}
          fields={productFields}
          values={values}
        />
      )}
    </Load>
  );
}

/** Stan magazynu jak w arkuszu operacyjnym: przyjęcie i wydanie wprost z wiersza. */
function Overview({ base, rows, manage, warehouses, horses, fields, values }: { base: string; rows: Product[]; manage: boolean; warehouses: Named[] | undefined; horses: Named[]; fields: FieldSpec[]; values: (p: Product) => Record<string, unknown> }) {
  const [move, setMove] = useState<{ type: string; productId?: string } | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState('');
  const current = rows.find((p) => p.id === open);
  const ready = Boolean(rows.length && warehouses?.length);
  const used = [...new Set(rows.map((p) => p.category))];
  const shown = rows
    .filter((p) => (!category || p.category === category) && p.name.toLocaleLowerCase('pl').includes(search.trim().toLocaleLowerCase('pl')))
    .sort((a, b) => Number(b.low || b.stock < b.min) - Number(a.low || a.stock < a.min) || a.name.localeCompare(b.name));
  const lowNow = (p: Product) => p.low || p.stock < p.min;
  const level = (p: Product) => (
    <View style={{ width: '100%', maxWidth: 200, gap: 4 }}>
      <Text variant="strong">{`${p.stock} ${p.unit}`}</Text>
      <Progress value={p.stock} max={Math.max(p.stock, p.target, p.min * 2)} tone={lowNow(p) ? 'danger' : 'primary'} />
    </View>
  );
  const actions = (p: Product) => (
    <View style={{ flexDirection: 'row', gap: 6 }}>
      {manage ? <Button compact variant="secondary" icon="add" title={t('stock.in')} onPress={() => setMove({ type: 'RECEIPT', productId: p.id })} /> : null}
      <Button compact variant="secondary" icon="remove" title={t('stock.out')} onPress={() => setMove({ type: 'ISSUE', productId: p.id })} />
    </View>
  );

  return (
    <>
      {warehouses?.length === 0 ? <Notice>{t('stock.needFirst')}</Notice> : null}
      <Row align="flex-end">
        <View style={{ width: 240 }}>
          <Field label={t('common.search')} value={search} onChangeText={setSearch} />
        </View>
        {used.length > 1 ? (
          <Chips items={[{ value: '', label: t('common.all') }, ...options('enum.stockCategory', used)]} value={category} onChange={setCategory} />
        ) : null}
        <View style={{ flexGrow: 1 }} />
        {ready ? <Button icon="swap-horizontal" title={t('stock.quick')} onPress={() => setMove({ type: manage ? 'RECEIPT' : 'ISSUE' })} /> : null}
        {manage ? (
          <Expander title={t('stock.addProduct')} icon="add">
            {(close) => <Form raw schema={productSchema} initial={{ category: 'FEED', unit: 'kg', active: true, safetyDays: 7, leadDays: 7 }} fields={fields} submitLabel={t('stock.addProduct')} submit={(v) => api('POST', `${base}/products`, v)} onDone={close} />}
          </Expander>
        ) : null}
      </Row>
      <Table
        empty={t('stock.empty')}
        rows={shown}
        onRow={(p) => setOpen(p.id)}
        selected={open}
        columns={[
          { key: 'name', title: t('stock.name'), flex: 2, render: (p) => (
            <View style={{ gap: 2 }}>
              <Text variant="strong">{p.name}</Text>
              <Text variant="caption" muted>{label('enum.stockCategory', p.category)}</Text>
            </View>
          ) },
          { key: 'stock', title: t('stock.column.stock'), flex: 2, render: level },
          { key: 'days', title: t('stock.column.days'), render: (p) => (lowNow(p) ? <Badge tone="danger">{t('stock.low')}</Badge> : p.daysLeft === null ? '—' : t('stock.days', { count: p.daysLeft })) },
          { key: 'actions', title: '', width: 230, align: 'right', render: (p) => (ready ? actions(p) : null) },
        ]}
        mobile={(p) => (
          <Item key={p.id} title={p.name} subtitle={`${p.stock} ${p.unit}`} badge={lowNow(p) ? t('stock.low') : null} alert onPress={() => setOpen(p.id)} right={<View />}>
            {ready ? actions(p) : null}
          </Item>
        )}
      />
      <Sheet open={Boolean(move)} title={t('stock.quick')} onClose={() => setMove(null)}>
        {move && warehouses ? <QuickMove base={base} products={rows} warehouses={warehouses} horses={horses} manage={manage} initial={move} onDone={() => setMove(null)} /> : null}
      </Sheet>
      <Sheet open={Boolean(current)} title={current?.name ?? ''} onClose={() => setOpen(null)}>
        {current ? (
          <>
            {level(current)}
            <Info name={t('stock.reserved')} value={current.reserved ? `${current.reserved} ${current.unit}` : null} />
            <Info name={t('stock.onOrder')} value={current.onOrder ? `${current.onOrder} ${current.unit}` : null} />
            <Info name={t('stock.daily')} value={current.daily ? `${current.daily} ${current.unit}` : null} />
            <Info name={t('stock.perHorse', { count: current.horses })} value={current.daily && current.dailyPerHorse ? `${current.dailyPerHorse} ${current.unit}` : null} />
            <Info name={t('stock.depletion')} value={current.depletion} />
            <Info name={t('stock.suggested')} value={current.suggested ? `${current.suggested} ${current.unit}` : null} />
            <Info name={t('stock.price')} value={current.priceGrosze === null ? null : money(current.priceGrosze)} />
            <Info name={t('stock.private', { horse: '' })} value={current.ownerHorseId ? horses.find((h) => h.id === current.ownerHorseId)?.name : null} />
            {current.estimatedShare ? <Text muted>{t('stock.estimatedShare', { percent: current.estimatedShare })}</Text> : null}
            {current.batches.map((b) => (
              <Item key={b.id} title={`${t('stock.batch')} ${b.code}`} subtitle={b.expiresOn} badge={label('enum.batch', b.status)}>
                {manage ? <Chips items={options('enum.batch', batchStatuses)} value={b.status} onChange={(status) => void api('PUT', `/v1/batches/${b.id}`, { status })} /> : null}
              </Item>
            ))}
            {manage ? (
              <Expander title={t('common.edit')} icon="create-outline">
                {(close) => <Form key={current.id} raw schema={productSchema} initial={values(current)} fields={fields} submitLabel={t('profile.save')} submit={(v) => api('PUT', `${base}/products/${current.id}`, v)} onDone={close} />}
              </Expander>
            ) : null}
          </>
        ) : null}
      </Sheet>
    </>
  );
}

function QuickMove({ base, products, warehouses, horses, manage, initial, onDone }: { base: string; products: Product[]; warehouses: Named[]; horses: Named[]; manage: boolean; initial: { type: string; productId?: string }; onDone: () => void }) {
  // Ostatnio użyty magazyn jest podpowiadany przy kolejnym ruchu.
  const [lastWarehouse, setLastWarehouse] = usePersisted<string>('stock.warehouse', '');
  const types = manage ? moveTypes : (['ISSUE', 'RETURN', 'LOSS'] as const);
  const [requestKey, setKey] = useState(() => Math.random().toString(36).slice(2));
  const units = [...new Set(products.flatMap((p) => [p.unit, ...p.units.map((u) => u.name)]))];
  const fields: FieldSpec[] = [
    { name: 'type', label: t('stock.type'), type: 'select', options: options('enum.move', types) },
    { name: 'productId', label: t('stock.name'), type: 'select', options: pick(products) },
    { name: 'warehouseId', label: t('stock.warehouse'), type: 'select', options: pick(warehouses) },
    ...(manage && warehouses.length > 1 ? [{ name: 'toWarehouseId', label: t('stock.toWarehouse'), type: 'select' as const, options: pick(warehouses) }] : []),
    { name: 'qty', label: t('stock.qty'), type: 'number' },
    { name: 'unit', label: t('stock.moveUnit'), type: 'select', options: units.map((u) => ({ value: u, label: u })) },
    { name: 'horseId', label: t('stock.horse'), type: 'select', options: pick(horses) },
    { name: 'reason', label: t('stock.reason') },
    { name: 'estimated', label: t('stock.estimated'), type: 'switch' },
    ...(manage
      ? [
          { name: 'batchCode', label: t('stock.batchCode') },
          { name: 'expiresOn', label: t('stock.expires'), placeholder: t('common.dateFormat') },
          { name: 'price', label: t('stock.unitPrice'), type: 'number' as const },
          { name: 'decrease', label: t('stock.decrease'), type: 'switch' as const },
        ]
      : []),
  ];
  const warehouseId = warehouses.find((w) => w.id === lastWarehouse)?.id ?? warehouses[0]?.id;
  return (
    <Form
      key={warehouseId}
      raw
      schema={moveSchema}
      initial={{ ...initial, warehouseId, unit: products.find((p) => p.id === initial.productId)?.unit }}
      fields={fields}
      submitLabel={t('stock.save')}
      success={t('stock.saved')}
      submit={async (v) => {
        await api('POST', `${base}/moves`, { ...(v as object), requestKey });
        setKey(Math.random().toString(36).slice(2));
        const chosen = (v as { warehouseId?: string }).warehouseId;
        if (chosen) setLastWarehouse(chosen);
      }}
      onDone={onDone}
    />
  );
}

function Moves({ base }: { base: string }) {
  const moves = useApi<Move[]>(`${base}/moves`);
  return (
    <Load query={moves}>
      {(rows) => (
        <Card list>
          {rows.length === 0 ? <Empty text={t('stock.noMoves')} /> : null}
          {rows.map((m) => (
            <Item
              key={m.id}
              title={`${m.qty > 0 ? '+' : ''}${m.qty} ${m.unit} · ${m.product}`}
              badge={m.estimated ? t('stock.estimated') : null}
              subtitle={[label('enum.move', m.type), m.warehouse, m.horse, m.reason, m.by, dateTime(m.at)].filter(Boolean).join(' · ')}
            />
          ))}
        </Card>
      )}
    </Load>
  );
}

function Counts({ base, products, warehouses }: { base: string; products: { value: string; label: string }[]; warehouses: Named[] }) {
  const reservations = useApi<{ id: string; product: string; qty: number; note: string | null }[]>(`${base}/reservations`);
  const product: FieldSpec = { name: 'productId', label: t('stock.name'), type: 'select', options: products };
  return (
    <>
      <Card title={t('stock.count')}>
        <Form
          raw
          schema={countSchema}
          initial={{ warehouseId: warehouses[0]?.id }}
          fields={[product, { name: 'warehouseId', label: t('stock.warehouse'), type: 'select', options: pick(warehouses) }, { name: 'counted', label: t('stock.counted'), type: 'number' }, { name: 'reason', label: t('stock.reason') }]}
          submitLabel={t('profile.save')}
          success={t('stock.saved')}
          submit={(v) => api('POST', `${base}/counts`, v)}
        />
      </Card>
      <Card title={t('stock.reservations')}>
        {reservations.data?.map((r) => (
          <Item key={r.id} title={`${r.qty} · ${r.product}`} subtitle={r.note}>
            <ActionButton title={t('stock.release')} run={() => api('DELETE', `${base}/reservations/${r.id}`)} />
          </Item>
        ))}
        <Expander title={t('stock.reserve')}>
          {(close) => (
            <Form raw schema={reservationSchema} fields={[product, { name: 'qty', label: t('stock.qty'), type: 'number' }, { name: 'note', label: t('tasks.note') }]} submitLabel={t('stock.reserve')} submit={(v) => api('POST', `${base}/reservations`, v)} onDone={close} />
          )}
        </Expander>
      </Card>
    </>
  );
}

function Suppliers({ base, suppliers, products, productName }: { base: string; suppliers: ReturnType<typeof useApi<Supplier[]>>; products: { value: string; label: string }[]; productName: (id: string) => string }) {
  const offers = useApi<{ id: string; supplierId: string; productId: string; priceGrosze: number; note: string | null; createdAt: string }[]>(`${base}/offers`);
  return (
    <Load query={suppliers}>
      {(rows) => (
        <Register
          path={`${base}/suppliers`}
          rows={rows}
          schema={supplierSchema}
          fields={[
            { name: 'name', label: t('stock.name') },
            { name: 'contact', label: t('stock.contact') },
            { name: 'terms', label: t('stock.terms'), type: 'multiline' },
            { name: 'leadDays', label: t('stock.leadDays'), type: 'number' },
            { name: 'active', label: t('stock.active'), type: 'switch' },
          ]}
          initial={{ active: true }}
          addLabel={t('stock.addSupplier')}
          empty={t('stock.offers')}
          title={(s) => s.name}
          subtitle={(s) => [s.contact, s.terms].filter(Boolean).join(' · ')}
          extra={(s) => (
            <Expander title={t('stock.offers')}>
              {() => (
                <>
                  {offers.data?.filter((o) => o.supplierId === s.id).map((o) => (
                    <Info key={o.id} name={`${productName(o.productId)} · ${dateTime(o.createdAt)}`} value={money(o.priceGrosze)} />
                  ))}
                  <Form
                    raw
                    schema={offerSchema}
                    initial={{ supplierId: s.id }}
                    fields={[{ name: 'productId', label: t('stock.name'), type: 'select', options: products }, { name: 'price', label: t('stock.price'), type: 'number' }]}
                    submitLabel={t('stock.addOffer')}
                    submit={(v) => api('POST', `${base}/offers`, { ...(v as object), supplierId: s.id })}
                  />
                </>
              )}
            </Expander>
          )}
        />
      )}
    </Load>
  );
}

function Purchases({ base, suppliers, products, warehouses }: { base: string; suppliers: Supplier[]; products: { value: string; label: string }[]; warehouses: Named[] }) {
  const purchases = useApi<Purchase[]>(`${base}/purchases`);
  const lineFields = [1, 2, 3].flatMap((n): FieldSpec[] => [
    { name: `p${n}`, label: t('stock.line', { n }), type: 'select', options: products },
    { name: `q${n}`, label: t('stock.qty'), type: 'number' },
    { name: `c${n}`, label: t('stock.unitPrice'), type: 'number' },
  ]);
  const toOrder = (v: Record<string, string>) => ({
    supplierId: v.supplierId,
    expectedOn: v.expectedOn,
    lines: [1, 2, 3].filter((n) => v[`p${n}`]).map((n) => ({ productId: v[`p${n}`], qty: v[`q${n}`], price: v[`c${n}`] })),
  });
  return (
    <>
      <Expander title={t('stock.order')}>
        {(close) => (
          <Card>
            <Form
              raw
              // Kształt formularza jest płaski; właściwa walidacja po złożeniu pozycji.
              schema={{ safeParse: (v: Record<string, string>) => purchaseSchema.safeParse(toOrder(v)) } as never}
              fields={[
                { name: 'supplierId', label: t('stock.supplier'), type: 'select', options: pick(suppliers) },
                { name: 'expectedOn', label: t('stock.expected'), placeholder: today() },
                ...lineFields,
              ]}
              submitLabel={t('stock.order')}
              submit={(v) => api('POST', `${base}/purchases`, toOrder(v as never))}
              onDone={close}
            />
          </Card>
        )}
      </Expander>
      <Load query={purchases}>
        {(rows) => (
          <Card list>
            {rows.length === 0 ? <Empty text={t('stock.noOrders')} /> : null}
            {rows.map((o) => (
              <Item
                key={o.id}
                title={`${o.supplier} · ${money(o.totalGrosze)}`}
                badge={label('enum.purchase', o.status)}
                subtitle={o.lines.map((l) => `${l.qty} ${l.unit} ${l.product}`).join(', ')}
              >
                <Row>
                  {o.status === 'DRAFT' ? <ActionButton title={t('stock.approve')} variant="primary" run={() => api('POST', `/v1/purchases/${o.id}/approve`)} /> : null}
                  {o.status === 'APPROVED' ? <ActionButton title={t('stock.delivered')} run={() => api('POST', `/v1/purchases/${o.id}/deliver`)} /> : null}
                  {o.status === 'APPROVED' || o.status === 'DELIVERED' ? (
                    <ActionButton title={t('stock.receive')} variant="primary" confirm run={() => api('POST', `/v1/purchases/${o.id}/receive`, { warehouseId: warehouses[0]?.id, lines: [] })} />
                  ) : null}
                  {o.status === 'DRAFT' || o.status === 'APPROVED' ? <ActionButton title={t('common.cancel')} confirm run={() => api('POST', `/v1/purchases/${o.id}/cancel`)} /> : null}
                </Row>
              </Item>
            ))}
          </Card>
        )}
      </Load>
    </>
  );
}
