import React from 'react';
import { endOfMonth, parseDate, startOfMonth } from '@internationalized/date';
import {
  Button as CalendarButton,
  Calendar,
  CalendarCell,
  CalendarGrid,
  Dialog,
  DialogTrigger,
  CalendarMonthPicker,
  CalendarYearPicker,
  Popover,
} from 'react-aria-components';
import { Select } from './Select';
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
  'tw:flex tw:size-10 tw:items-center tw:justify-center tw:cursor-pointer tw:rounded-full tw:border-0 tw:bg-transparent tw:text-2xl tw:text-inherit tw:hover:bg-(--tr-gray-lighter) tw:disabled:cursor-default tw:disabled:opacity-30 tw:rtl:rotate-180';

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
  const minimum = min && parseDate(min);
  const maximum = max && parseDate(max);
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
          className="tw:flex tw:w-11 tw:cursor-pointer tw:shrink-0 tw:items-center tw:justify-center tw:rounded-md tw:border tw:border-solid tw:border-(--tr-panel-border) tw:bg-brand-primary/10 tw:text-teal-800 tw:hover:bg-brand-primary/20"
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
          className="tw:z-[1100] tw:box-border tw:w-[min(344px,calc(100vw-28px))] tw:max-h-[90dvh] tw:overflow-auto tw:rounded-xl tw:border tw:border-solid tw:border-(--tr-panel-border) tw:bg-(--tr-panel-bg) tw:p-2 tw:text-(--tr-text-color) tw:shadow-xl"
        >
          <Dialog aria-label={calendarLabel} className="tw:outline-none">
            {({ close }) => (
              <>
                <Calendar
                  aria-label={calendarLabel}
                  value={selectedDay(iso)}
                  minValue={minimum || undefined}
                  maxValue={maximum || undefined}
                  onChange={date => {
                    const selected = date.toString();
                    const day = dayFirst
                      ? selected.split('-').reverse().join('-')
                      : selected;
                    onChange(timed ? day + (value.slice(10) || ' 00:00') : day);
                    close();
                  }}
                >
                  <header className="tw:grid tw:grid-cols-[40px_minmax(0,1fr)_minmax(72px,0.65fr)_40px] tw:items-center tw:gap-1 tw:py-1">
                    <CalendarButton slot="previous" className={navigation}>
                      ‹
                    </CalendarButton>
                    <CalendarMonthPicker format="long">
                      {({ items, value, onChange, 'aria-label': label }) => (
                        <Select
                          aria-label={label}
                          className="tw:h-10 tw:cursor-pointer tw:appearance-auto tw:px-1 tw:font-semibold"
                          value={value}
                          onChange={event => onChange(event.target.value)}
                        >
                          {items.map(({ id, formatted, date }) => (
                            <option
                              key={id}
                              value={id}
                              disabled={Boolean(
                                (minimum &&
                                  endOfMonth(date).compare(minimum) < 0) ||
                                (maximum &&
                                  startOfMonth(date).compare(maximum) > 0),
                              )}
                            >
                              {formatted}
                            </option>
                          ))}
                        </Select>
                      )}
                    </CalendarMonthPicker>
                    <CalendarYearPicker visibleYears={51}>
                      {({ items, value, onChange, 'aria-label': label }) => (
                        <Select
                          aria-label={label}
                          className="tw:h-10 tw:cursor-pointer tw:appearance-auto tw:px-1 tw:font-semibold"
                          value={value}
                          onChange={event => onChange(event.target.value)}
                        >
                          {items.map(({ id, formatted }) => (
                            <option key={id} value={id}>
                              {formatted}
                            </option>
                          ))}
                        </Select>
                      )}
                    </CalendarYearPicker>
                    <CalendarButton slot="next" className={navigation}>
                      ›
                    </CalendarButton>
                  </header>
                  <CalendarGrid
                    weekdayStyle="short"
                    className="tw:my-1 tw:w-full tw:table-fixed tw:text-center tw:text-base tw:[&_th]:py-2 tw:[&_th]:text-center tw:[&_th]:text-xs tw:[&_th]:font-semibold tw:[&_th]:text-(--tr-text-muted)"
                  >
                    {date => (
                      <CalendarCell
                        date={date}
                        className="tw:flex tw:mx-auto tw:size-[min(11.5vw,44px)] tw:cursor-pointer tw:items-center tw:justify-center tw:rounded-full tw:tabular-nums tw:data-hovered:bg-(--tr-gray-lighter) tw:data-selected:bg-teal-700 tw:data-selected:font-semibold tw:data-selected:text-white tw:data-disabled:cursor-default tw:data-disabled:opacity-30 tw:data-outside-month:invisible tw:data-today:ring-1 tw:data-today:ring-inset tw:data-today:ring-teal-700 tw:data-focus-visible:outline-2"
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
