/// <reference lib="es2021.intl" />
import React, { useEffect, useState } from 'react';
import { Button } from '@trustroots/ui/Button';
import { Input } from '@trustroots/ui/Input';
import http from '@trustroots/core/http-client';
import type { CitySearch } from '@/modules/core/client/utils/location';
import type { PublicTrip } from '../../shared/public-trip';

const visitDate = new Intl.DateTimeFormat('en-GB', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  timeZone: 'UTC',
});

function Dates({
  first,
  last,
  setFirst,
  setLast,
  required = false,
}: {
  first: string;
  last: string;
  setFirst: (value: string) => void;
  setLast: (value: string) => void;
  required?: boolean;
}) {
  return (
    <div className="tw:grid tw:grid-cols-2 tw:gap-2">
      <label>
        {required ? 'Arrival' : 'From'}
        <Input
          type="date"
          value={first}
          required={required}
          onChange={event => setFirst(event.target.value)}
        />
      </label>
      <label>
        {required ? 'Departure' : 'Until'}
        <Input
          type="date"
          min={first}
          value={last}
          required={required}
          onChange={event => setLast(event.target.value)}
        />
      </label>
    </div>
  );
}

export default function UpcomingVisits({ city }: { city: CitySearch }) {
  const [open, setOpen] = useState(false);
  return (
    <section
      className="member-card-surface tw:mx-2.5 tw:mb-3"
      aria-label="Upcoming visits"
    >
      <Button
        type="button"
        variant="soft"
        intent="primary"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        Upcoming visits to {city.name}
      </Button>
      {open && <VisitList city={city} key={city.placeId} />}
    </section>
  );
}

function VisitList({ city }: { city: CitySearch }) {
  const [from, setFrom] = useState('');
  const [until, setUntil] = useState('');
  const [publishing, setPublishing] = useState(false);
  const [arrival, setArrival] = useState('');
  const [departure, setDeparture] = useState('');
  const [revision, setRevision] = useState(0);
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState('');
  const [notice, setNotice] = useState('');
  const [results, setResults] = useState<{
    key: string;
    trips?: PublicTrip[];
  }>();
  const invalid = Boolean(from && until && from > until);
  const key = JSON.stringify([city.placeId, from, until, revision]);
  useEffect(() => {
    if (invalid) return;
    const controller = new AbortController();
    http
      .get<PublicTrip[]>('/api/public-trips', {
        params: {
          placeId: city.placeId,
          from: from || undefined,
          until: until || undefined,
        },
        signal: controller.signal,
      })
      .then(({ data }) => {
        if (!controller.signal.aborted) setResults({ key, trips: data });
      })
      .catch(() => {
        if (!controller.signal.aborted) setResults({ key });
      });
    return () => controller.abort();
  }, [key, city.placeId, from, until, invalid]);

  async function change(id?: string) {
    setBusy(true);
    setActionError('');
    setNotice('');
    try {
      if (id) {
        await http.delete('/api/public-trips/' + id);
        setNotice('Your visit has been withdrawn.');
      } else {
        await http.post('/api/public-trips', {
          placeId: city.placeId,
          destination: city.name,
          ...city.centre,
          arrival,
          departure,
        });
        setPublishing(false);
        setArrival('');
        setDeparture('');
        setFrom('');
        setUntil('');
        setNotice('Your visit is published.');
      }
      setRevision(value => value + 1);
    } catch {
      setActionError(
        id
          ? 'Could not withdraw your visit. Try again.'
          : 'Could not publish your visit. Check your dates and try again.',
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="tw:mt-3 tw:grid tw:gap-3">
      {!publishing && (
        <>
          <fieldset>
            <legend className="tw:mb-1 tw:text-base tw:font-semibold">
              Dates you can host
            </legend>
            <Dates
              first={from}
              last={until}
              setFirst={setFrom}
              setLast={setUntil}
            />
          </fieldset>
          {invalid ? (
            <p role="alert">Choose an end date on or after the start date.</p>
          ) : results?.key !== key ? (
            <p role="status">Loading visits…</p>
          ) : !results.trips ? (
            <div role="alert">
              Could not load visits.{' '}
              <Button onClick={() => setRevision(value => value + 1)}>
                Try again
              </Button>
            </div>
          ) : !results.trips.length ? (
            <p>No published visits match these dates.</p>
          ) : (
            <ul className="tw:m-0 tw:list-none tw:p-0">
              {results.trips.map(trip => {
                const name = trip.user.displayName || trip.user.username;
                const username = encodeURIComponent(trip.user.username);
                return (
                  <li
                    key={trip._id}
                    className="tw:grid tw:gap-1 tw:border-b tw:border-(--tr-control-border) tw:py-3"
                  >
                    <div>
                      <span
                        aria-hidden="true"
                        className="tw:mr-2 tw:inline-block tw:size-3 tw:rounded-full tw:bg-(--tr-brand-primary)"
                      />
                      <a href={'/profile/' + username}>{name}</a>
                    </div>
                    <div>
                      <span>
                        {visitDate.formatRange(
                          new Date(trip.arrival),
                          new Date(trip.departure),
                        )}
                      </span>
                    </div>
                    {trip.own ? (
                      <Button
                        disabled={busy}
                        onClick={() => void change(trip._id)}
                      >
                        Withdraw my visit
                      </Button>
                    ) : (
                      <Button
                        intent="primary"
                        variant="outline"
                        className="tw:justify-self-start"
                        render={<a href={'/messages/' + username} />}
                      >
                        Message {name}
                      </Button>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </>
      )}
      {publishing ? (
        <form
          className="tw:grid tw:gap-2"
          onSubmit={event => {
            event.preventDefault();
            void change();
          }}
        >
          <h3>Publish your visit to {city.name}</h3>
          <Dates
            first={arrival}
            last={departure}
            setFirst={setArrival}
            setLast={setDeparture}
            required
          />
          <p>
            Signed-in members can see your destination, dates and profile. You
            can withdraw your visit at any time.
          </p>
          <Button type="submit" disabled={busy} intent="primary">
            Publish visit
          </Button>
          <Button
            type="button"
            disabled={busy}
            onClick={() => {
              setPublishing(false);
              setArrival('');
              setDeparture('');
              setActionError('');
            }}
          >
            Cancel
          </Button>
        </form>
      ) : (
        <Button
          intent="primary"
          variant="outline"
          onClick={() => setPublishing(true)}
        >
          Add my visit
        </Button>
      )}
      {notice && <p role="status">{notice}</p>}
      {actionError && <p role="alert">{actionError}</p>}
    </div>
  );
}
