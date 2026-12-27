"use client";

import Link from "next/link";
import { useActionState, useEffect, useRef, useState } from "react";

import { BestDayNote } from "@/components/best-day";
import type { AssigneeOption } from "@/lib/crew";
import {
  CUSTOMER_STATUSES,
  CUSTOMER_STATUS_LABELS,
  NOTIFICATION_PREFERENCES,
  NOTIFICATION_PREFERENCE_LABELS,
  PREFERRED_DAYS,
  PREFERRED_DAY_LABELS,
  type CustomerField,
  type CustomerFormValues,
} from "@/lib/customers/schema";
import { weekdayOf } from "@/lib/dates";
import type { BestDayAnswer } from "@/lib/routes/best-day";
import { VISITS_AHEAD } from "@/lib/schedule/constants";
import { emptyServiceFormValues, type ServiceKind } from "@/lib/schedule/service";

import { ServiceFields } from "../schedule/service-fields";
import type { CustomerFormState } from "./actions";

type Props = {
  action: (state: CustomerFormState, formData: FormData) => Promise<CustomerFormState>;
  initialValues: CustomerFormValues;
  submitLabel: string;
  cancelHref: string;
  // Add customer: book their work in the same step, and fold the less-used details away.
  booking?: { today: string; firstVisit: string; assignees?: AssigneeOption[] };
};

// "thursday" for a Thursday; nothing for a Sunday (not a working day) or no date.
const weekdayKey = (date: string) => (date ? PREFERRED_DAYS[weekdayOf(date) - 1] : undefined);

// Fields folded under "More details" when adding a customer.
const MORE_DETAILS: readonly CustomerField[] = [
  "billing_address",
  "access_instructions",
  "service_notes",
  "preferred_day",
  "status",
  "notification_preference",
  "customer_since",
];

export function CustomerForm({ action, initialValues, submitLabel, cancelHref, booking }: Props) {
  const [state, formAction, pending] = useActionState(action, {
    values: initialValues,
    service: booking ? emptyServiceFormValues(booking.firstVisit) : undefined,
  });
  const values = state.values;
  const errors = state.fieldErrors ?? {};
  const serviceErrors = state.serviceErrors ?? {};
  const firstInvalid = Object.keys(errors)[0] ?? Object.keys(serviceErrors)[0];

  // The work being booked with a new customer, and their preferred day, which follows the
  // first visit's weekday (for a repeat service) until it's picked by hand.
  const [kind, setKind] = useState<ServiceKind>(state.service?.kind ?? "none");
  const [startDate, setStartDate] = useState(state.service?.start_date ?? "");
  const [preferredDay, setPreferredDay] = useState<string>(() =>
    kind === "repeat" ? (weekdayKey(startDate) ?? values.preferred_day) : values.preferred_day,
  );
  const [dayTouched, setDayTouched] = useState(false);
  const followDay = (date: string, k: ServiceKind) => {
    if (dayTouched) return;
    setPreferredDay((k === "repeat" ? weekdayKey(date) : undefined) ?? initialValues.preferred_day);
  };
  const [detailsOpen, setDetailsOpen] = useState(false);
  const bestDay = useBestDay();
  const detailsHaveError = MORE_DETAILS.some((f) => errors[f]);

  // React resets a form after its action runs, and a <select> doesn't pick up a changed
  // defaultValue, so after an error it would snap back to its original option.
  // Remounting the form whenever the submitted values change keeps every input showing
  // exactly what was submitted.
  const formKey = JSON.stringify([values, state.service]);

  // For a new customer, default "Customer since" to today in the owner's own time zone,
  // which only the browser knows (the server would use UTC and could be a day ahead).
  const sinceRef = useRef<HTMLInputElement>(null);
  const defaultSinceToToday = initialValues.customer_since === "";
  useEffect(() => {
    const input = sinceRef.current;
    if (defaultSinceToToday && input && !input.value) input.value = new Date().toLocaleDateString("en-CA");
  }, [defaultSinceToToday, formKey]);

  // Props shared by every input: id/name and error wiring.
  const field = (name: CustomerField) => ({
    id: name,
    name,
    autoFocus: name === firstInvalid,
    "aria-invalid": errors[name] ? true : undefined,
    "aria-describedby": errors[name] ? `${name}-error` : undefined,
  });
  const error = (name: CustomerField) =>
    errors[name] ? (
      <div id={`${name}-error`} className="field-error">
        {errors[name]}
      </div>
    ) : null;

  return (
    <form key={formKey} action={formAction} noValidate className="panel panel-body customer-form">
      {state.error && (
        <div className="notice error" role="alert">
          {state.error}
        </div>
      )}
      {(Object.keys(errors).length > 0 || Object.keys(serviceErrors).length > 0) && (
        <div className="notice error" role="alert">
          Please fix the highlighted fields.
        </div>
      )}
      {state.duplicate && (
        <div className="notice warn" role="alert">
          <b>{state.duplicate.name}</b> already has this phone number on file — could this be the same customer?
          <div className="notice-actions">
            <Link className="btn secondary small" href={`/customers/${state.duplicate.id}`}>
              View {state.duplicate.name}
            </Link>
            <button className="btn small" type="submit" name="confirm_duplicate" value="1" disabled={pending}>
              Add anyway
            </button>
          </div>
        </div>
      )}

      <div className="row2">
        <div className="field">
          <label htmlFor="first_name">First name</label>
          <input {...field("first_name")} defaultValue={values.first_name} autoComplete="off" maxLength={100} />
          {error("first_name")}
        </div>
        <div className="field">
          <label htmlFor="last_name">Last name</label>
          <input {...field("last_name")} defaultValue={values.last_name} autoComplete="off" maxLength={100} />
          {error("last_name")}
        </div>
      </div>
      <div className="row2">
        <div className="field">
          <label htmlFor="phone">Phone</label>
          <input {...field("phone")} type="tel" defaultValue={values.phone} autoComplete="off" maxLength={40} />
          {error("phone")}
        </div>
        <div className="field">
          <label htmlFor="email">Email</label>
          <input {...field("email")} type="email" defaultValue={values.email} autoComplete="off" maxLength={254} />
          {error("email")}
        </div>
      </div>
      <div className="field">
        <label htmlFor="property_address">Property address</label>
        <input
          {...field("property_address")}
          defaultValue={values.property_address}
          autoComplete="off"
          maxLength={300}
          onBlur={booking ? (e) => bestDay.find(e.target.value) : undefined}
        />
        <BestDayNote answer={bestDay.answer} looking={bestDay.looking} />
        {error("property_address")}
      </div>
      <div className="field checkbox">
        <label>
          <input type="checkbox" name="sms_opt_in" defaultChecked={values.sms_opt_in} />
          OK to text them (they agreed to texts)
        </label>
      </div>

      {booking && (
        <ServiceFields
          kind={kind}
          onKindChange={(k) => {
            setKind(k);
            followDay(startDate, k);
          }}
          startDate={startDate}
          onStartDateChange={(date) => {
            setStartDate(date);
            followDay(date, kind);
          }}
          defaults={state.service ?? emptyServiceFormValues(booking.firstVisit)}
          errors={serviceErrors}
          firstInvalid={firstInvalid}
          today={booking.today}
          assignees={booking.assignees}
          allowNone
          // (For a one-time job, the note under the address says it.)
          bestDays={kind === "repeat" ? bestDay.answer?.fits : undefined}
        />
      )}

      <Details folded={Boolean(booking)} open={detailsOpen || detailsHaveError} onToggle={setDetailsOpen}>
      <div className="field">
        <label htmlFor="billing_address">Billing address</label>
        <input
          {...field("billing_address")}
          defaultValue={values.billing_address}
          placeholder="Same as property"
          autoComplete="off"
          maxLength={300}
        />
        {error("billing_address")}
      </div>
      <div className="field">
        <label htmlFor="access_instructions">Gate / access instructions</label>
        <input
          {...field("access_instructions")}
          defaultValue={values.access_instructions}
          autoComplete="off"
          maxLength={1000}
        />
        {error("access_instructions")}
      </div>
      <div className="field">
        <label htmlFor="service_notes">Service notes</label>
        <textarea {...field("service_notes")} defaultValue={values.service_notes} maxLength={2000} />
        {error("service_notes")}
      </div>
      <div className="row3">
        <div className="field">
          <label htmlFor="preferred_day">Preferred day</label>
          <select
            {...field("preferred_day")}
            value={preferredDay}
            onChange={(e) => {
              setPreferredDay(e.target.value);
              setDayTouched(true);
            }}
          >
            {PREFERRED_DAYS.map((day) => (
              <option key={day} value={day}>
                {PREFERRED_DAY_LABELS[day]}
              </option>
            ))}
          </select>
          {error("preferred_day")}
        </div>
        <div className="field">
          <label htmlFor="status">Status</label>
          <select {...field("status")} defaultValue={values.status}>
            {CUSTOMER_STATUSES.map((status) => (
              <option key={status} value={status}>
                {CUSTOMER_STATUS_LABELS[status]}
              </option>
            ))}
          </select>
          <div className="hint">Inactive takes their repeat visits off the schedule until they&apos;re active again. One-time jobs stay.</div>
          {error("status")}
        </div>
        <div className="field">
          <label htmlFor="notification_preference">Notification preference</label>
          <select {...field("notification_preference")} defaultValue={values.notification_preference}>
            {NOTIFICATION_PREFERENCES.map((pref) => (
              <option key={pref} value={pref}>
                {NOTIFICATION_PREFERENCE_LABELS[pref]}
              </option>
            ))}
          </select>
          {error("notification_preference")}
        </div>
      </div>
      <div className="row3">
        <div className="field">
          <label htmlFor="customer_since">Customer since</label>
          <input {...field("customer_since")} ref={sinceRef} type="date" defaultValue={values.customer_since} />
          {error("customer_since")}
        </div>
      </div>
      </Details>

      <div className="form-actions">
        <Link className="btn secondary" href={cancelHref}>
          Cancel
        </Link>
        <button className="btn" type="submit" disabled={pending}>
          {pending
            ? "Saving…"
            : !booking || kind === "none"
              ? submitLabel
              : kind === "one_time"
                ? `${submitLabel} & book visit`
                : `${submitLabel} & book ${VISITS_AHEAD} visits`}
        </button>
      </div>
    </form>
  );
}

// Adding a customer: the best day for the address just typed. Asked for when the owner leaves
// the address field; if it can't be worked out, booking works exactly as it would without it.
function useBestDay() {
  const [answer, setAnswer] = useState<BestDayAnswer>();
  const [looking, setLooking] = useState(false);
  const asked = useRef("");
  const find = async (typed: string) => {
    const address = typed.trim();
    if (address === asked.current) return;
    asked.current = address;
    setAnswer(undefined);
    // Too short to be a street address.
    setLooking(address.length >= 5);
    if (address.length < 5) return;
    let found: BestDayAnswer | undefined;
    try {
      const response = await fetch("/schedule/best-day", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ address }),
      });
      if (response.ok) found = await response.json();
    } catch {
      // Offline, or the page is closing.
    }
    // The address may have been changed again in the meantime.
    if (asked.current !== address) return;
    setAnswer(found);
    setLooking(false);
  };
  return { answer, looking, find };
}

// Adding a customer: the less-used details fold under "More details" (opened when one of
// them has an error). Editing shows everything.
function Details({
  folded,
  open,
  onToggle,
  children,
}: {
  folded: boolean;
  open: boolean;
  onToggle: (open: boolean) => void;
  children: React.ReactNode;
}) {
  if (!folded) return <>{children}</>;
  return (
    <details className="more-details" open={open} onToggle={(e) => onToggle(e.currentTarget.open)}>
      <summary>More details (gate code, notes, billing address, preferred day…)</summary>
      <div className="more-details-body">{children}</div>
    </details>
  );
}
