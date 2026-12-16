import React from 'react';
import { parseDate } from '@internationalized/date';
import {
  Button as CalendarButton,
  Calendar,
  CalendarCell,
  CalendarGrid,
  Dialog,
  DialogTrigger,
  Heading,
  Popover,
} from 'react-aria-components';
import { Input } from './Input';
import { Button } from './Button';

type DatePickerProps = Pick<
  React.ComponentProps<typeof Input>,
  | 'aria-describedby'
  | 'aria-labelledby'
  | 'aria-invalid'
  | 'id'
  | 'required'
  | 'fieldSize'
> & {
  value: string;
  onChange: (value: string) => void;
  format: 'dd-mm-yyyy' | 'yyyy-mm-dd' | 'yyyy-mm-dd hh:mm';
  calendarLabel: string;
  clearLabel: string;
  min?: string;
  max?: string;
};

function selectedDay(value: string) {
  // Partial or impossible dates stay editable without selecting a different day.
  try {
    return parseDate(value);
  } catch {
    return null;
  }
}

const navigation =
  'tw:flex tw:size-10 tw:items-center tw:justify-center tw:rounded-full tw:border-0 tw:bg-transparent tw:text-2xl tw:hover:bg-(--tr-gray-lighter) tw:disabled:opacity-30';

export function DatePicker({
  value,
  onChange,
  format,
  calendarLabel,
  clearLabel,
  min,
  max,
  ...input
}: DatePickerProps) {
  const dayFirst = format === 'dd-mm-yyyy';
  const timed = format === 'yyyy-mm-dd hh:mm';
  const iso = dayFirst
    ? value.split('-').reverse().join('-')
    : value.slice(0, 10);
  return (
    <div data-slot="date-picker" className="tw:flex tw:items-stretch tw:gap-1">
      <Input
        {...input}
        type="text"
        className="tw:min-w-0 tw:flex-1"
        placeholder={format}
        inputMode={timed ? 'text' : 'numeric'}
        value={value}
        onChange={event => {
          const text = event.target.value;
          if (!timed && /^\d{8}$/.test(text)) {
            const parts = dayFirst ? /^(..)(..)(....)$/ : /^(....)(..)(..)$/;
            onChange(text.replace(parts, '$1-$2-$3'));
          } else onChange(text);
        }}
      />
      <DialogTrigger>
        <CalendarButton
          aria-label={calendarLabel}
          className="tw:flex tw:w-10 tw:shrink-0 tw:items-center tw:justify-center tw:rounded-md tw:border tw:border-solid tw:border-(--tr-panel-border) tw:bg-(--tr-panel-bg) tw:text-(--tr-text-color) tw:hover:bg-(--tr-gray-lighter)"
        >
          <svg
            width="20"
            height="20"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            aria-hidden="true"
          >
            <rect x="3" y="5" width="18" height="16" rx="2" />
            <path d="M7 3v4m10-4v4M3 11h18m-13 5h2" />
          </svg>
        </CalendarButton>
        <Popover
          placement="bottom end"
          className="tw:z-[1100] tw:max-h-[90dvh] tw:overflow-auto tw:rounded-xl tw:border tw:border-solid tw:border-(--tr-panel-border) tw:bg-(--tr-panel-bg) tw:p-3 tw:text-(--tr-text-color) tw:shadow-xl"
        >
          <Dialog aria-label={calendarLabel} className="tw:outline-none">
            {({ close }) => (
              <>
                <Calendar
                  aria-label={calendarLabel}
                  value={selectedDay(iso)}
                  minValue={(min && parseDate(min)) || undefined}
                  maxValue={(max && parseDate(max)) || undefined}
                  onChange={date => {
                    const selected = date.toString();
                    const day = dayFirst
                      ? selected.split('-').reverse().join('-')
                      : selected;
                    onChange(timed ? day + (value.slice(10) || ' 00:00') : day);
                    close();
                  }}
                >
                  <header className="tw:flex tw:items-center tw:justify-between">
                    <CalendarButton slot="previous" className={navigation}>
                      ‹
                    </CalendarButton>
                    <Heading className="tw:m-0 tw:text-base tw:font-semibold" />
                    <CalendarButton slot="next" className={navigation}>
                      ›
                    </CalendarButton>
                  </header>
                  <CalendarGrid className="tw:my-2 tw:text-center tw:text-sm tw:[&_th]:text-center tw:[&_th]:font-medium">
                    {date => (
                      <CalendarCell
                        date={date}
                        className="tw:flex tw:size-[min(11vw,40px)] tw:cursor-pointer tw:items-center tw:justify-center tw:rounded-full tw:tabular-nums tw:data-hovered:bg-(--tr-gray-lighter) tw:data-selected:bg-(--tr-text-color) tw:data-selected:text-white tw:data-disabled:cursor-default tw:data-disabled:opacity-30 tw:data-outside-month:invisible tw:data-today:underline tw:data-focus-visible:outline-2"
                      />
                    )}
                  </CalendarGrid>
                </Calendar>
                <Button
                  variant="link"
                  intent="neutral"
                  size="sm"
                  onClick={() => {
                    onChange('');
                    close();
                  }}
                >
                  {clearLabel}
                </Button>
              </>
            )}
          </Dialog>
        </Popover>
      </DialogTrigger>
    </div>
  );
}
