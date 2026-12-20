export type FormState = {
  error: string | null;
  email?: string;
  handle?: string;
};

export const initialFormState: FormState = { error: null };
