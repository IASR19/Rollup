import { Box, Checkbox, FormHelperText, MenuItem, OutlinedInput, type OutlinedInputProps, Select } from '@mui/material';
import { type ReactNode, useId } from 'react';

import { tokens } from '@/theme/tokens';

interface BaseProps {
  label: ReactNode;
  help?: ReactNode;
  error?: string | null;
  required?: boolean;
}

function FieldShell({ id, label, help, error, children }: BaseProps & { id: string; children: ReactNode }) {
  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: '7px', minWidth: 0 }}>
      <Box component="label" htmlFor={id} sx={{ fontSize: 13, fontWeight: 600, color: tokens.label }}>
        {label}
      </Box>
      {children}
      {(error || help) && (
        <FormHelperText id={`${id}-help`} error={Boolean(error)} sx={{ m: 0 }}>
          {error || help}
        </FormHelperText>
      )}
    </Box>
  );
}

type TextFieldProps = BaseProps &
  Omit<OutlinedInputProps, 'error' | 'onChange'> & {
    onValueChange?: (value: string) => void;
  };

/** Label above the input (design: .field), MUI OutlinedInput underneath. */
export function TextInput({ label, help, error, onValueChange, id: idProp, inputProps, ...input }: TextFieldProps) {
  const auto = useId();
  const id = idProp ?? auto;
  return (
    <FieldShell id={id} label={label} help={help} error={error}>
      <OutlinedInput
        id={id}
        fullWidth
        error={Boolean(error)}
        onChange={(e) => onValueChange?.(e.target.value)}
        {...input}
        // Merged last so a caller's inputProps (e.g. maxLength) never drops the help/error link.
        inputProps={{
          ...inputProps,
          'aria-describedby': error || help ? `${id}-help` : undefined,
        }}
      />
    </FieldShell>
  );
}

/** Decimal input with Brazilian comma; keeps the typed text, parsing happens on submit. */
export function DecimalInput(props: TextFieldProps & { suffix?: string }) {
  const { suffix, ...rest } = props;
  return (
    <TextInput
      inputMode="decimal"
      autoComplete="off"
      endAdornment={
        suffix ? (
          <Box component="span" sx={{ color: tokens.muted, fontSize: 13, pl: 1 }}>
            {suffix}
          </Box>
        ) : undefined
      }
      {...rest}
    />
  );
}

export function TextArea(props: TextFieldProps & { rows?: number }) {
  const { rows = 3, ...rest } = props;
  return <TextInput multiline minRows={rows} {...rest} />;
}

export interface Option {
  value: string;
  label: string;
  disabled?: boolean;
}

export function SelectInput({
  label,
  help,
  error,
  value,
  options,
  onValueChange,
  placeholder,
  disabled,
  required,
}: BaseProps & {
  value: string;
  options: Option[];
  onValueChange: (v: string) => void;
  placeholder?: string;
  disabled?: boolean;
}) {
  const id = useId();
  return (
    <FieldShell id={id} label={label} help={help} error={error} required={required}>
      <Select
        id={id}
        value={value}
        displayEmpty
        onChange={(e) => onValueChange(String(e.target.value))}
        input={<OutlinedInput fullWidth error={Boolean(error)} />}
        disabled={disabled}
        inputProps={{
          'aria-label': typeof label === 'string' ? label : undefined,
        }}
        MenuProps={{ PaperProps: { sx: { borderRadius: '6px', mt: 0.5 } } }}
      >
        {placeholder && (
          <MenuItem value="" disabled>
            <Box component="span" sx={{ color: tokens.muted }}>
              {placeholder}
            </Box>
          </MenuItem>
        )}
        {options.map((o) => (
          <MenuItem key={o.value} value={o.value} disabled={o.disabled}>
            {o.label}
          </MenuItem>
        ))}
      </Select>
    </FieldShell>
  );
}

export function CheckLine({ checked, onChange, children }: { checked: boolean; onChange: (v: boolean) => void; children: ReactNode }) {
  const id = useId();
  return (
    <Box
      component="label"
      htmlFor={id}
      sx={{
        display: 'flex',
        gap: 1,
        alignItems: 'flex-start',
        fontSize: 13,
        color: tokens.label,
        cursor: 'pointer',
      }}
    >
      <Checkbox id={id} checked={checked} onChange={(e) => onChange(e.target.checked)} sx={{ p: 0, mt: '1px' }} />
      <Box component="span">{children}</Box>
    </Box>
  );
}

export function fieldError(fieldErrors: Record<string, string[]> | undefined, key: string): string | null {
  return fieldErrors?.[key]?.[0] ?? null;
}
