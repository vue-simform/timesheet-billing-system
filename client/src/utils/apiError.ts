import axios from 'axios';

interface ApiErrorBody {
  error?: {
    code?: string;
    message?: string;
    requestId?: string;
    details?: { formErrors?: string[]; fieldErrors?: Record<string, string[] | undefined> };
  };
}

// For validation errors, surface the server's field messages ("hours: Use 0.25 h steps").
function validationMessage(body: ApiErrorBody): string | null {
  const details = body.error?.details;
  if (body.error?.code !== 'VALIDATION_ERROR' || !details) return null;
  const fieldMessages = Object.entries(details.fieldErrors ?? {}).flatMap(([field, msgs]) =>
    (msgs ?? []).map((m) => `${field}: ${m}`),
  );
  const all = [...(details.formErrors ?? []), ...fieldMessages];
  return all.length > 0 ? all.join(' · ') : null;
}

// One place that turns API failures into user-facing text (see .claude/rules/client-vue.md).
export function apiErrorMessage(error: unknown): string {
  if (!axios.isAxiosError<ApiErrorBody>(error)) return 'Something went wrong';
  if (!error.response) return 'Cannot reach the server. Check your connection and try again.';

  const { status, data } = error.response;
  switch (status) {
    case 400:
      return validationMessage(data) ?? data?.error?.message ?? 'Invalid request';
    case 401:
      return data?.error?.message ?? 'Please sign in';
    case 403:
      return 'You are not allowed to do that';
    case 409:
      return data?.error?.message ?? 'Week already approved';
    case 423:
      // The server names the locked month ("October 2026 is locked for invoicing…") when it can.
      return data?.error?.message && data.error.message !== 'This period is locked'
        ? data.error.message
        : 'This period is locked';
    case 429:
      return 'Too many requests. Please wait a moment and try again.';
    default:
      if (status >= 500) {
        const ref = data?.error?.requestId ? ` (ref: ${data.error.requestId})` : '';
        return `Something went wrong on our side${ref}`;
      }
      return data?.error?.message ?? 'Request failed';
  }
}
