import { horseSexes } from '@eq/contracts';
import { t } from '@eq/i18n';
import { options, type FieldSpec } from './kit';

export const horseFields = (scope: { identity: boolean; notes: boolean }): FieldSpec[] => [
  { name: 'name', label: t('horse.name') },
  { name: 'breed', label: t('horse.breed') },
  { name: 'sex', label: t('horse.sex'), type: 'select', options: options('enum.sex', horseSexes) },
  { name: 'birthDate', label: t('horse.birthDate'), placeholder: t('common.dateFormat') },
  { name: 'color', label: t('horse.color') },
  { name: 'heightCm', label: t('horse.height'), type: 'number' },
  { name: 'weightKg', label: t('horse.weight'), type: 'number' },
  ...(scope.identity
    ? [
        { name: 'ueln', label: t('horse.ueln') },
        { name: 'chip', label: t('horse.chip') },
        { name: 'passport', label: t('horse.passport') },
      ]
    : []),
  ...(scope.notes
    ? [{ name: 'privateNotes', label: t('horse.privateNotes'), type: 'multiline' as const }]
    : []),
];
