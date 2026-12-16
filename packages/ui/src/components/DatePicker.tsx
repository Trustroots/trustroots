import React from 'react';
import {
  endOfMonth,
  getLocalTimeZone,
  parseDate,
  startOfMonth,
  today,
} from '@internationalized/date';
import {
  Button as CalendarButton,
  Calendar,
  CalendarCell,
  CalendarGrid,
  Dialog,
  DialogTrigger,
  I18nProvider,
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
  todayLabel: string;
  locale: string;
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

// The year picker enumerates years by adding one. At the final representable
// year (9999) that operation saturates, so keep navigation one year below it.
const lastDay = '9998-12-31';

function formatEntry(text: string, format: DatePickerProps['format']) {
  // Insert separators when the next group starts, leaving deletions and
  // explicitly formatted input alone.
  if (format === 'dd-mm-yyyy') {
    return text
      .replace(/^(\d{2})(\d)/, '$1-$2')
      .replace(/^(\d{2}-\d{2})(\d)/, '$1-$2');
  }
  const date = text
    .replace(/^(\d{4})(\d)/, '$1-$2')
    .replace(/^(\d{4}-\d{2})(\d)/, '$1-$2');
  return format === 'yyyy-mm-dd hh:mm'
    ? date
        .replace(/^(\d{4}-\d{2}-\d{2})(\d)/, '$1 $2')
        .replace(/^(\d{4}-\d{2}-\d{2} \d{2})(\d)/, '$1:$2')
    : date;
}

function calendarLocale(locale: string) {
  try {
    return new Intl.Locale(locale.replace(/_/g, '-'), {
      calendar: 'gregory',
    }).toString();
  } catch {
    // Invalid saved language preferences should not prevent editing a date.
    return 'en';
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
  todayLabel,
  locale,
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
  const maximum = parseDate(max && max < lastDay ? max : lastDay);

  const current = today(dayFirst ? getLocalTimeZone() : 'UTC');
  function choose(selected: string) {
    const day = dayFirst ? selected.split('-').reverse().join('-') : selected;
    const time = /(?:^|[T\s])([01]\d:[0-5]\d|2[0-3]:[0-5]\d)\s*$/.exec(
      value,
    )?.[1];
    onChange(timed ? day + ' ' + (time ?? '00:00') : day);
  }
  return (
    <I18nProvider locale={calendarLocale(locale)}>
      <div
        data-slot="date-picker"
        className="tw:flex tw:items-stretch tw:rounded-md tw:focus-within:ring-2 tw:focus-within:ring-brand-primary"
      >
        <Input
          {...input}
          type="text"
          dir="ltr"
          className="tw:min-w-0 tw:flex-1 tw:rounded-e-none"
          placeholder={format}
          inputMode={timed ? 'text' : 'numeric'}
          value={value}
          onChange={event => {
            const text = event.target.value;
            onChange(
              event.target.selectionStart === text.length
                ? formatEntry(text, format)
                : text,
            );
          }}
        />
        <DialogTrigger>
          <CalendarButton
            aria-label={calendarLabel}
            className="tw:flex tw:w-11 tw:cursor-pointer tw:shrink-0 tw:items-center tw:justify-center tw:rounded-e-md tw:border tw:border-s-0 tw:border-solid tw:border-(--tr-panel-border) tw:bg-brand-primary/10 tw:text-(--tr-text-color) tw:hover:bg-brand-primary/20"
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
                    maxValue={maximum}
                    onChange={date => {
                      choose(date.toString());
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
                                  startOfMonth(date).compare(maximum) > 0,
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
                          className="tw:flex tw:mx-auto tw:size-[min(11.5vw,44px)] tw:cursor-pointer tw:items-center tw:justify-center tw:rounded-full tw:tabular-nums tw:data-hovered:bg-(--tr-gray-lighter) tw:data-selected:bg-[color-mix(in_srgb,var(--tr-brand-primary)_64%,black)] tw:data-selected:font-semibold tw:data-selected:text-white tw:data-disabled:cursor-default tw:data-disabled:opacity-30 tw:data-outside-month:invisible tw:data-today:ring-1 tw:data-today:ring-inset tw:data-today:ring-brand-primary tw:data-focus-visible:outline-2"
                        />
                      )}
                    </CalendarGrid>
                  </Calendar>
                  <div className="tw:flex tw:items-center tw:justify-between tw:border-0 tw:border-t tw:border-solid tw:border-(--tr-panel-border) tw:pt-2">
                    <Button
                      variant="ghost"
                      intent="neutral"
                      disabled={Boolean(
                        (minimum && current.compare(minimum) < 0) ||
                        current.compare(maximum) > 0,
                      )}
                      onClick={() => {
                        choose(current.toString());
                        close();
                      }}
                    >
                      {todayLabel}
                    </Button>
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
                  </div>
                </>
              )}
            </Dialog>
          </Popover>
        </DialogTrigger>
      </div>
    </I18nProvider>
  );
}
