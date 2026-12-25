import { horseCategories } from '@eq/contracts';
import { options, type FieldSpec } from './kit';

export const categoryField = (name: string, label: string, allowed: readonly string[] = horseCategories): FieldSpec => ({
  name,
  label,
  type: 'multi',
  options: options('enum.category', allowed),
});
