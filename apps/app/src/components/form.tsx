import { isMessageKey, t } from '@eq/i18n';
import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation } from '@tanstack/react-query';
import {
  Controller,
  useForm,
  type Control,
  type DefaultValues,
  type FieldValues,
  type Path,
} from 'react-hook-form';
import type { TextInputProps } from 'react-native';
import type { z } from 'zod';
import { Button, Field, Notice } from './ui';

/** Formularz = schemat z @eq/contracts + akcja. Błędy akcji pokazuje pod polami. */
export function useZodForm<T extends FieldValues>(
  schema: z.ZodType<T, T>,
  defaultValues: DefaultValues<T>,
  action: (values: T) => Promise<unknown>,
) {
  const form = useForm<T>({ resolver: zodResolver(schema), defaultValues });
  const mutation = useMutation({ mutationFn: action });
  const submit = () => {
    if (mutation.isPending) return;
    void form.handleSubmit((values) => mutation.mutate(values))();
  };
  return { form, mutation, submit };
}

export function FormField<T extends FieldValues>({
  control,
  name,
  ...props
}: TextInputProps & { control: Control<T>; name: Path<T>; label: string; hint?: string }) {
  return (
    <Controller
      control={control}
      name={name}
      render={({ field, fieldState }) => {
        const message = fieldState.error?.message;
        return (
          <Field
            {...props}
            ref={field.ref}
            value={field.value}
            onChangeText={field.onChange}
            onBlur={field.onBlur}
            error={message && isMessageKey(message) ? t(message) : message}
          />
        );
      }}
    />
  );
}

export function SubmitRow({
  title,
  onPress,
  pending,
  error,
}: {
  title: string;
  onPress: () => void;
  pending: boolean;
  error: Error | null;
}) {
  return (
    <>
      {error ? <Notice tone="error">{error.message}</Notice> : null}
      <Button block title={title} onPress={onPress} busy={pending} />
    </>
  );
}

export const emailProps = {
  keyboardType: 'email-address',
  autoCapitalize: 'none',
  autoComplete: 'email',
  textContentType: 'emailAddress',
  autoCorrect: false,
} as const satisfies TextInputProps;
