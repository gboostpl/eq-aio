import type { EmergencySheet, TaskInfo } from '@eq/contracts';
import { t } from '@eq/i18n';
import { Redirect } from 'expo-router';
import { Info, Load, Page } from '../../components/kit';
import { dateTime, plDate, today } from '../../components/money';
import { Button, Card, Notice, Text } from '../../components/ui';
import { useApi } from '../../lib/api';
import { useAppContext } from '../../lib/context';
import { printHtml } from '../../lib/print';

const escape = (value: string) => value.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
const contacts = (h: EmergencySheet['horses'][number]) =>
  h.ownerContacts.map((c) => [c.name, c.phone, c.emergencyName && `${c.emergencyName} ${c.emergencyPhone ?? ''}`].filter(Boolean).join(', '));

function sheetHtml(sheet: EmergencySheet, tasks: TaskInfo[]) {
  const row = (cells: string[]) => `<tr>${cells.map((c) => `<td>${escape(c)}</td>`).join('')}</tr>`;
  const head = (cells: string[]) => `<tr>${cells.map((c) => `<th>${escape(c)}</th>`).join('')}</tr>`;
  return `<!doctype html><meta charset="utf-8"><title>${escape(sheet.organizationName)}</title>
<style>body{font:12px system-ui,sans-serif;margin:16px}table{border-collapse:collapse;width:100%;margin-bottom:16px}td,th{border:1px solid #999;padding:4px 6px;text-align:left;vertical-align:top;white-space:pre-line}</style>
<h1>${escape(sheet.organizationName)} – ${escape(t('emergency.title'))}</h1>
<p>${escape(t('emergency.generated', { at: dateTime(sheet.generatedAt) }))} · 112</p>
<table>${head([t('boxes.box'), t('emergency.horse'), t('emergency.info'), t('emergency.vet'), t('emergency.owner')])}
${sheet.horses.map((h) => row([h.boxName ?? '–', `${h.horseName}${h.away ? ` (${t('emergency.away')})` : ''}`, h.emergencyInfo ?? '–', h.vetContact ?? '–', contacts(h).join('\n') || '–'])).join('')}</table>
<h2>${escape(t('emergency.tasks', { date: plDate(today()) }))}</h2>
<table>${head([t('emergency.time'), t('records.title'), t('emergency.horse'), ''])}
${tasks.filter((x) => x.status === 'OPEN').map((x) => row([x.time, x.instructions ? `${x.title}\n${x.instructions}` : x.title, x.horseName ?? '', '☐'])).join('')}</table>`;
}

export default function Emergency() {
  const { membership } = useAppContext();
  const id = membership?.organizationId;
  const allowed = membership?.permissions.includes('tasks.execute');
  const sheet = useApi<EmergencySheet>(allowed ? `/v1/orgs/${id}/emergency` : null);
  const tasks = useApi<TaskInfo[]>(allowed ? `/v1/orgs/${id}/tasks?date=${today()}` : null);
  if (!allowed) return <Redirect href="/" />;
  return (
    <Page title={t('emergency.title')}>
      <Notice>{t('emergency.hint')}</Notice>
      <Load query={sheet}>
        {(data) => (
          <>
            <Button icon="print-outline" title={t('emergency.print')} onPress={() => void printHtml(sheetHtml(data, tasks.data ?? []))} />
            {data.horses.map((h) => (
              <Card key={h.horseId} title={h.horseName}>
                <Info name={t('boxes.box')} value={h.boxName} />
                {h.away ? <Text variant="label">{t('emergency.away')}</Text> : null}
                <Info name={t('emergency.info')} value={h.emergencyInfo} />
                <Info name={t('emergency.vet')} value={h.vetContact} />
                <Info name={t('emergency.owner')} value={contacts(h).join('\n')} />
              </Card>
            ))}
          </>
        )}
      </Load>
    </Page>
  );
}
