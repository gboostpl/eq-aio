import {
  inviteMemberSchema,
  locationSchema,
  orgPermissions,
  orgRoles,
  orgSchema,
  orgTypes,
  rolePermissions,
  type Member,
  type OrgDetail,
  type OrgPermission,
  type OrgRole,
} from '@eq/contracts';
import { t } from '@eq/i18n';
import { router } from 'expo-router';
import { useState } from 'react';
import { api, useApi } from '../lib/api';
import { History } from './history';
import { ActionButton, Chips, Empty, Expander, Form, Info, Item, label, Load, options, Page } from './kit';
import { Card, Text } from './ui';

function MemberEditor({ org, member }: { org: OrgDetail; member: Member }) {
  const [role, setRole] = useState<OrgRole>(member.role);
  const [permissions, setPermissions] = useState<OrgPermission[]>(member.permissions);
  const path = `/v1/orgs/${org.id}/members/${member.id}`;
  const roles = org.my.role === 'OWNER' ? orgRoles : orgRoles.filter((r) => r !== 'OWNER');
  return (
    <>
      <Chips
        items={options('enum.role', roles)}
        value={role}
        onChange={(next) => {
          setRole(next as OrgRole);
          setPermissions([...rolePermissions[next as OrgRole]]);
        }}
      />
      <Text variant="label">{t('org.permissions')}</Text>
      <Chips
        items={options('enum.permission', orgPermissions)}
        value={permissions}
        onChange={(p) => {
          const value = p as OrgPermission;
          setPermissions(permissions.includes(value) ? permissions.filter((x) => x !== value) : [...permissions, value]);
        }}
      />
      <ActionButton
        title={member.status === 'PENDING' ? t('org.approve') : t('profile.save')}
        variant="primary"
        run={() => api('PUT', path, { role, permissions })}
      />
      <ActionButton title={t('org.removeMember')} confirm run={() => api('DELETE', path)} />
    </>
  );
}

function Members({ org }: { org: OrgDetail }) {
  const manage = org.my.permissions.includes('members.manage');
  const members = useApi<Member[]>(`/v1/orgs/${org.id}/members`);
  return (
    <>
      {manage ? (
        <Expander title={t('org.invite')}>
          {() => (
            <Card>
              <Form
                schema={inviteMemberSchema}
                initial={{ role: 'STAFF' }}
                fields={[
                  { name: 'email', label: t('field.email'), type: 'email' },
                  {
                    name: 'role',
                    label: t('org.role'),
                    type: 'select',
                    options: options('enum.role', org.my.role === 'OWNER' ? orgRoles : orgRoles.slice(1)),
                  },
                ]}
                submitLabel={t('invitations.send')}
                success={t('invitations.sent')}
                submit={(v) => api('POST', `/v1/orgs/${org.id}/invitations`, v)}
              />
            </Card>
          )}
        </Expander>
      ) : null}
      <Card>
        <Load query={members}>
          {(list) =>
            list.length ? (
              list.map((m) => (
                <Item
                  key={m.id}
                  title={m.name}
                  subtitle={m.email || null}
                  badge={m.status === 'PENDING' ? t('org.pending') : label('enum.role', m.role)}
                >
                  {manage ? (
                    <Expander title={t('org.manageMember')}>{() => <MemberEditor org={org} member={m} />}</Expander>
                  ) : null}
                </Item>
              ))
            ) : (
              <Empty text={t('records.empty')} />
            )
          }
        </Load>
      </Card>
    </>
  );
}

function Details({ org }: { org: OrgDetail }) {
  const manage = org.my.permissions.includes('org.manage');
  const locationFields = [
    { name: 'name', label: t('org.locationName') },
    { name: 'address', label: t('org.address') },
  ];
  return (
    <>
      <Card>
        <Info name={t('org.type')} value={label('enum.orgType', org.type)} />
        <Info name={t('org.phone')} value={org.phone} />
        <Info name={t('field.email')} value={org.email} />
        <Info name={t('org.role')} value={label('enum.role', org.my.role)} />
        <Info name={t('org.joinCode')} value={org.joinCode} />
        {org.joinCode ? <Text variant="caption" muted>{t('org.joinCodeHint')}</Text> : null}
        {manage ? (
          <Expander title={t('org.edit')}>
            {(close) => (
              <Form
                schema={orgSchema}
                initial={org}
                fields={[
                  { name: 'name', label: t('org.name') },
                  { name: 'type', label: t('org.type'), type: 'select', options: options('enum.orgType', orgTypes) },
                  { name: 'phone', label: t('org.phone') },
                  { name: 'email', label: t('field.email'), type: 'email' },
                ]}
                submitLabel={t('profile.save')}
                submit={(v) => api('PUT', `/v1/orgs/${org.id}`, v)}
                onDone={close}
              />
            )}
          </Expander>
        ) : null}
      </Card>
      <Card
        title={t('org.locations')}
        list
        action={
          manage ? (
          <Expander title={t('org.addLocation')}>
            {(close) => (
              <Form
                schema={locationSchema}
                fields={locationFields}
                submitLabel={t('org.addLocation')}
                submit={(v) => api('POST', `/v1/orgs/${org.id}/locations`, v)}
                onDone={close}
              />
            )}
          </Expander>
          ) : null
        }
      >
        {org.locations.map((l) => (
          <Item key={l.id} title={l.name} subtitle={l.address}>
            {manage ? (
              <Expander title={t('org.editLocation')}>
                {(close) => (
                  <Form
                    schema={locationSchema}
                    initial={l}
                    fields={locationFields}
                    submitLabel={t('profile.save')}
                    submit={(v) => api('PUT', `/v1/orgs/${org.id}/locations/${l.id}`, v)}
                    onDone={close}
                  />
                )}
              </Expander>
            ) : null}
          </Item>
        ))}
      </Card>
      <ActionButton
        title={t('org.leave')}
        confirm
        run={async () => {
          await api('DELETE', `/v1/orgs/${org.id}/members/${org.my.id}`);
          router.replace('/');
        }}
      />
    </>
  );
}

export function Organization({ id, back }: { id: string; back?: boolean }) {
  const org = useApi<OrgDetail>(`/v1/orgs/${id}`);
  const [tab, setTab] = useState('details');
  return (
    <Load query={org}>
      {(data) => {
        const { permissions } = data.my;
        const tabs = [
          'details',
          ...(permissions.includes('members.manage') || permissions.includes('horses.view') ? ['members'] : []),
          ...(permissions.includes('members.manage') ? ['history'] : []),
        ];
        return (
          <Page title={data.name} back={back}>
            <Chips tabs items={options('org.tab', tabs)} value={tab} onChange={setTab} />
            {tab === 'details' ? <Details org={data} /> : null}
            {tab === 'members' ? <Members org={data} /> : null}
            {tab === 'history' ? <History path={`/v1/orgs/${data.id}/history`} /> : null}
          </Page>
        );
      }}
    </Load>
  );
}
