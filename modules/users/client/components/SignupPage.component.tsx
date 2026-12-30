import { useMutation, useQuery } from '@tanstack/react-query';
import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearch } from '@tanstack/react-router';
import { Button } from '@trustroots/ui/Button';
import { Input } from '@trustroots/ui/Input';
import { Select } from '@trustroots/ui/Select';
import { AuthPasswordInput } from './AuthPasswordInput';
import useDesktopAutofocus from '@/modules/core/client/hooks/use-desktop-autofocus';
import { useTranslation } from 'react-i18next';
import { cn } from '@trustroots/ui/cn';

import { useAnalytics } from '@trustroots/analytics/client';
import { useAuth } from '@trustroots/core/auth';
import * as authApi from '@/modules/users/client/api/auth.api';
import { getUsernameValidationError } from '@/modules/users/client/utils/auth';
import type { CircleMembershipUpdate, SignupCircles } from '../member-circles';
import type { ProfileTribe } from '../../shared/profile';
import type { UserProfile } from '../types';
import type { AuthenticatedUser } from '../api/auth.api';
import { readApiError } from '../utils/api-error';
import {
  signupExperienceLevels,
  type SignupExperience,
} from '../../shared/signup-experience';

import {
  SIGNUP_USERNAME_REGEX as USERNAME_PATTERN,
  USERNAME_MIN_LENGTH as USERNAME_MINLENGTH,
  USERNAME_MAX_LENGTH as USERNAME_MAXLENGTH,
  SIGNUP_USERNAME_FORMAT_MESSAGE,
} from '@/modules/users/client/config/username.client.constants';
import { Alert } from '@trustroots/ui/Alert';

function formatMemberCount(count: number) {
  if (count === 0) {
    return 'No members yet';
  }

  if (count === 1) {
    return 'One member';
  }

  return `${Number(count).toLocaleString()} members`;
}

function SignupTribePanel({
  circles: { getCircleBackgroundStyle, JoinButton },
  tribe,
  user,
  onMembershipUpdated,
}: {
  circles: Pick<SignupCircles, 'getCircleBackgroundStyle' | 'JoinButton'>;
  tribe: ProfileTribe;
  user?: UserProfile;
  onMembershipUpdated: (data: CircleMembershipUpdate) => void;
}) {
  return (
    <div
      className="panel tribe tribe-image"
      style={getCircleBackgroundStyle(tribe, '906x240')}
    >
      <div
        className={cn('tribe-content', {
          'is-image': tribe.image,
        })}
      >
        <div>
          <h3 className="tribe-label">{tribe.label}</h3>
          <div className="tribe-meta">{formatMemberCount(tribe.count)}</div>
        </div>
        <JoinButton
          look={{ intent: 'primary' }}
          tribe={tribe}
          user={user || undefined}
          onUpdated={onMembershipUpdated}
          source="signup"
        />
      </div>
    </div>
  );
}

type UsernameFieldErrors = Partial<
  Record<
    'required' | 'minlength' | 'maxlength' | 'pattern' | 'username',
    boolean
  >
>;

function getCurrentUsernameFieldErrors(username: string): UsernameFieldErrors {
  const errors: UsernameFieldErrors = {};

  if (!username) {
    errors.required = true;
    return errors;
  }

  if (username.length < USERNAME_MINLENGTH) {
    errors.minlength = true;
  }

  if (username.length > USERNAME_MAXLENGTH) {
    errors.maxlength = true;
  }

  if (!USERNAME_PATTERN.test(username)) {
    errors.pattern = true;
  }

  return errors;
}

function isEmailTakenError(error: unknown) {
  return (
    readApiError(error).message === 'Account with this email exists already.'
  );
}

export default function SignupPage({ circles }: { circles: SignupCircles }) {
  const { track } = useAnalytics();
  const firstNameInput = useDesktopAutofocus<HTMLInputElement>();
  const { t } = useTranslation('users');
  const { user, setUser } = useAuth() as {
    user: UserProfile | null;
    setUser: (user: UserProfile | AuthenticatedUser) => void;
  };
  const { tribe: tribeSlug } = useSearch({ strict: false });
  const navigate = useNavigate();
  const [credentials, setCredentials] = useState({
    acquisitionStory: '',
    ageConfirmed: false,
    email: '',
    firstName: '',
    lastName: '',
    newsletter: false,
    password: '',
    username: '',
  });
  const [hostingExperience, setHostingExperience] = useState('');
  const [stayingExperience, setStayingExperience] = useState('');
  const experienceLabels: Record<SignupExperience, string> = {
    none: t('No experience yet'),
    once: t('Once'),
    few: t('A few times'),
    many: t('Many times'),
  };
  const [step, setStep] = useState(1);
  const [showPassword, setShowPassword] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');
  const [suggestedTribesLimit, setSuggestedTribesLimit] = useState(4);
  const [usernameDirty, setUsernameDirty] = useState(false);
  const [usernameAvailable, setUsernameAvailable] = useState(true);
  const [usernamePending, setUsernamePending] = useState(false);
  const [usernameValidationMessage, setUsernameValidationMessage] =
    useState('');

  useEffect(() => {
    // Signed-in members on step 1 are redirected away by the next effect.
    if (user && step === 1) return;
    track('signup_step_viewed', { step: step as 1 | 2 | 3 });
  }, [step]);

  useEffect(() => {
    if (user && step === 1) {
      void navigate({ to: '/search' });
    }
  }, [step, user]);

  const referredTribe = useQuery({
    queryKey: ['signup-referred-circle', tribeSlug],
    queryFn: () => circles.get(tribeSlug),
    enabled: !!tribeSlug,
    retry: false,
    staleTime: Infinity,
  });
  const tribe = referredTribe.data?._id ? referredTribe.data : null;
  const { data: circleDirectory } = useQuery({
    queryKey: ['signup-circles'],
    queryFn: () => circles.read({ limit: 40 }),
    enabled: !tribeSlug || !referredTribe.isPending,
    retry: false,
    staleTime: Infinity,
  });
  const suggestedTribes = useMemo(
    () =>
      (circleDirectory ?? [])
        .filter(
          suggestedTribe =>
            suggestedTribe._id !== tribe?._id &&
            suggestedTribe.slug !== 'trustroots-volunteers',
        )
        .sort(() => Math.random() - 0.5),
    [circleDirectory, tribe?._id],
  );

  useEffect(() => {
    if (!usernameDirty || !credentials.username) {
      setUsernamePending(false);
      return undefined;
    }

    const fieldErrors = getCurrentUsernameFieldErrors(credentials.username);

    if (Object.keys(fieldErrors).length > 0) {
      setUsernamePending(false);
      setUsernameAvailable(false);
      return undefined;
    }

    let isMounted = true;
    const timeoutId = window.setTimeout(async () => {
      setUsernamePending(true);
      setUsernameValidationMessage('');

      try {
        const result = await authApi.validateSignup({
          username: credentials.username,
        });

        if (isMounted) {
          setUsernameAvailable(result?.valid !== false);
          setUsernameValidationMessage(result?.message || '');
        }
      } catch {
        if (isMounted) {
          setUsernameAvailable(true);
        }
      } finally {
        if (isMounted) {
          setUsernamePending(false);
        }
      }
    }, 1000);

    return () => {
      isMounted = false;
      window.clearTimeout(timeoutId);
    };
  }, [credentials.username, usernameDirty]);

  const usernameErrors = useMemo(() => {
    const errors = getCurrentUsernameFieldErrors(credentials.username);

    if (usernameDirty && !usernamePending && !usernameAvailable) {
      errors.username = true;
    }

    return errors;
  }, [credentials.username, usernameAvailable, usernameDirty, usernamePending]);

  const usernameErrorMessage = getUsernameValidationError({
    patternMessage: SIGNUP_USERNAME_FORMAT_MESSAGE,
    usernameMessage: usernameValidationMessage || undefined,
    errors: usernameErrors,
    isDirty: usernameDirty,
    isValid: Object.keys(usernameErrors).length === 0,
    usernameMaxlength: USERNAME_MAXLENGTH,
    usernameMinlength: USERNAME_MINLENGTH,
    value: credentials.username,
  });

  function getIncompleteField(values: typeof credentials) {
    if (!values.firstName.trim()) {
      return { id: 'firstName', message: t('Enter your first name.') };
    }
    if (!values.email) {
      return { id: 'email', message: t('Enter your email address.') };
    }
    if (
      Object.keys(
        values.username === credentials.username
          ? usernameErrors
          : getCurrentUsernameFieldErrors(values.username),
      ).length > 0
    ) {
      return { id: 'username', message: t('Check your username.') };
    }
    if (values.password.length < 8) {
      return {
        id: 'password',
        message: t('Use at least 8 characters for your password.'),
      };
    }
    if (!values.ageConfirmed) {
      return {
        id: 'ageConfirmed',
        message: t('Confirm that you are 18 or older.'),
      };
    }
    return null;
  }

  const incompleteField = getIncompleteField(credentials);
  const isStepOneValid = !incompleteField && !usernamePending;

  // Autofill can populate multiple inputs but only emit a change for one.
  // Read the whole first step so validation and signup use what is visible.
  function readCredentials(form: HTMLFormElement) {
    const data = new FormData(form);
    const text = (name: string) => String(data.get(name) ?? '');
    return {
      acquisitionStory: text('acquisitionStory'),
      ageConfirmed: data.has('ageConfirmed'),
      email: text('email'),
      firstName: text('firstName'),
      lastName: text('lastName'),
      newsletter: data.has('newsletter'),
      password: text('password'),
      username: text('username').trim(),
    };
  }

  function handleMembershipUpdated(data: CircleMembershipUpdate) {
    if (data?.user) {
      setUser(data.user);
    }
  }

  function handleOpenRules(event: React.MouseEvent<HTMLAnchorElement>) {
    event.preventDefault();
    track('signup_rules_opened');
    window.location.assign('/rules');
  }

  const signup = useMutation({
    mutationFn: async (submitted: typeof credentials) => {
      const newUser = await authApi
        .signup({
          ...submitted,
          hostingExperience: signupExperienceLevels.find(
            level => level === hostingExperience,
          ),
          stayingExperience: signupExperienceLevels.find(
            level => level === stayingExperience,
          ),
        })
        .catch((error: unknown) => {
          // The server answers 400 for every failure, so only the message tells
          // an existing email apart from anything else.
          track('signup_failed', {
            reason: isEmailTakenError(error) ? 'email_taken' : 'other',
          });
          throw error;
        });
      track('signup_completed', { referred_circle: tribe?._id ? 'yes' : 'no' });
      if (!tribe?._id) return newUser;

      const membership = await circles.join(tribe._id);
      track('circle_joined', { source: 'signup' });
      return membership.user || newUser;
    },
    onSuccess: authenticatedUser => {
      setStep(2);
      setUser(authenticatedUser);
    },
  });
  const isLoading = signup.isPending;
  const isEmailTaken = signup.isError && isEmailTakenError(signup.error);
  const requestError =
    signup.isError && !isEmailTaken
      ? (readApiError(signup.error).message ??
        'Something went wrong while signing you up. Try again!')
      : '';

  function syncCredentials(event: React.SyntheticEvent<HTMLFormElement>) {
    if (step !== 1 || isLoading) return;
    const current = readCredentials(event.currentTarget);
    if (isEmailTaken && current.email !== credentials.email) signup.reset();
    setCredentials(current);
  }

  function handleSubmitSignup(form: HTMLFormElement) {
    if (step !== 1 || isLoading) return;
    const submitted = readCredentials(form);
    setCredentials(submitted);
    if (!submitted.ageConfirmed) {
      track('signup_failed', { reason: 'age_not_confirmed' });
      signup.reset();
      setErrorMessage(
        t('You must confirm that you are 18 years old or older to sign up.'),
      );
      return;
    }

    if (getIncompleteField(submitted) || usernamePending) return;

    setErrorMessage('');
    signup.mutate(submitted);
  }

  const visibleSuggestedTribes = suggestedTribes.slice(0, suggestedTribesLimit);

  return (
    <section className="tw:page-container container-spacer">
      {(errorMessage || requestError) && (
        <Alert className="tw:text-center" intent="danger" role="alert">
          {errorMessage || requestError}
        </Alert>
      )}
      <form
        className="signin form-horizontal"
        noValidate
        onChange={syncCredentials}
        onFocusCapture={syncCredentials}
        onBlurCapture={syncCredentials}
        onSubmit={event => {
          event.preventDefault();
          handleSubmitSignup(event.currentTarget);
        }}
      >
        <div className="tw:grid-row">
          <div className="tw:grid-col-12 text-center">
            <h3>Join Trustroots</h3>
            {tribe?._id && step < 3 && (
              <p className="font-brand-light signup-tribe">
                + Circle {tribe.label}
              </p>
            )}
            <div className="signup-steps">
              <div
                className={cn({
                  'font-brand-light': step !== 1,
                  'font-brand-semibold signup-step-active': step === 1,
                })}
              >
                <div className="signup-step-indicator">1</div>
                Info
              </div>
              <div className="signup-step-line" />
              <div
                className={cn({
                  'font-brand-light': step !== 2,
                  'font-brand-semibold signup-step-active': step === 2,
                })}
              >
                <div className="signup-step-indicator">2</div>
                Circles
              </div>
              <div className="signup-step-line" />
              <div
                className={cn({
                  'font-brand-light': step !== 3,
                  'font-brand-semibold signup-step-active': step === 3,
                })}
              >
                <div className="signup-step-indicator">3</div>
                Done
              </div>
            </div>
          </div>
        </div>

        <div className="tw:grid-row signup-form-steps">
          {step === 1 && (
            <div className="signup-form-step">
              <div className="tw:grid-col-10 tw:grid-offset-1 tw:sm:grid-col-8 tw:min-[576px]:grid-offset-2 tw:md:grid-col-6 tw:sm:grid-offset-3">
                <div className="form-group">
                  <label
                    htmlFor="firstName"
                    className="tw:sm:grid-col-4 control-label"
                  >
                    First Name
                  </label>
                  <div className="tw:sm:grid-col-8">
                    <Input
                      ref={firstNameInput}
                      type="text"
                      required
                      id="firstName"
                      name="firstName"
                      autoComplete="given-name"
                      fieldSize="lg"
                      disabled={isLoading}
                    />
                  </div>
                </div>
                <div className="form-group">
                  <label
                    htmlFor="lastName"
                    className="tw:sm:grid-col-4 control-label"
                  >
                    {t('Last name (optional)')}
                  </label>
                  <div className="tw:sm:grid-col-8">
                    <Input
                      type="text"
                      id="lastName"
                      name="lastName"
                      autoComplete="family-name"
                      aria-describedby="lastNameHelp"
                      fieldSize="lg"
                      disabled={isLoading}
                    />
                    <p className="help-block" id="lastNameHelp">
                      {t(
                        'You can use a nickname. You don’t need to share your full name.',
                      )}
                    </p>
                  </div>
                </div>
                <div className="form-group">
                  <label
                    htmlFor="email"
                    className="tw:sm:grid-col-4 control-label"
                  >
                    Email
                  </label>
                  <div className="tw:sm:grid-col-8">
                    <Input
                      type="email"
                      required
                      id="email"
                      name="email"
                      autoComplete="email"
                      fieldSize="lg"
                      disabled={isLoading}
                    />
                    {isEmailTaken && (
                      <Alert intent="danger" role="alert">
                        Account with this email exists already.{' '}
                        <a
                          href={`/password/forgot?userhandle=${encodeURIComponent(
                            credentials.email,
                          )}`}
                        >
                          Try recover password?
                        </a>
                      </Alert>
                    )}
                  </div>
                </div>
                <div className="form-group">
                  <label
                    htmlFor="username"
                    className="tw:sm:grid-col-4 control-label"
                  >
                    Username
                  </label>
                  <div className="tw:sm:grid-col-8">
                    <Input
                      type="text"
                      required
                      id="username"
                      name="username"
                      autoComplete="username"
                      autoCorrect="off"
                      spellCheck={false}
                      autoCapitalize="off"
                      fieldSize="lg"
                      aria-invalid={Boolean(usernameErrorMessage)}
                      aria-describedby={
                        usernameErrorMessage
                          ? 'signup-username-error'
                          : undefined
                      }
                      className="tw:aria-invalid:border-[#dc3545] tw:aria-invalid:shadow-[0_0_3px_white] tw:aria-invalid:focus:border-[#dc3545] tw:aria-invalid:focus:shadow-[0_0_3px_white]"
                      disabled={isLoading}
                      onBlur={event => {
                        event.currentTarget.value =
                          event.currentTarget.value.trim();
                        setUsernameDirty(true);
                      }}
                    />
                    {usernameErrorMessage && (
                      <p className="help-block" id="signup-username-error">
                        {usernameErrorMessage}
                      </p>
                    )}
                  </div>
                </div>
                <div className="form-group">
                  <label
                    htmlFor="password"
                    className="tw:sm:grid-col-4 control-label"
                  >
                    Password
                  </label>
                  <div className="tw:sm:grid-col-8">
                    <AuthPasswordInput
                      required
                      visible={showPassword}
                      onToggleVisibility={() =>
                        setShowPassword(current => !current)
                      }
                      id="password"
                      name="password"
                      autoComplete="new-password"
                      autoCapitalize="off"
                      minLength={8}
                      disabled={isLoading}
                    />
                    {credentials.password &&
                      credentials.password.length < 8 && (
                        <p className="help-block">
                          Minimum length 8 characters.
                        </p>
                      )}
                  </div>
                </div>
                <div className="form-group">
                  <div className="tw:sm:grid-col-8 tw:min-[576px]:grid-offset-4">
                    <label htmlFor="ageConfirmed">
                      <input
                        type="checkbox"
                        id="ageConfirmed"
                        name="ageConfirmed"
                        autoComplete="off"
                        required
                        disabled={isLoading}
                      />{' '}
                      {t('I am 18 years old or older.')}
                    </label>
                  </div>
                </div>
                <div className="form-group signup-newsletter">
                  <div className="tw:sm:grid-col-8 tw:min-[576px]:grid-offset-4">
                    <label className="signup-newsletter-label">
                      <input
                        type="checkbox"
                        name="newsletter"
                        disabled={isLoading}
                      />
                      Subscribe to community news
                    </label>
                    <br />
                    <br />
                  </div>
                </div>
                <div className="form-group">
                  <div className="tw:grid-col-8 tw:sm:grid-col-8 tw:min-[576px]:grid-offset-4 text-muted">
                    <p>
                      By signing up you agree to abide to our{' '}
                      <span className="d-inline d-sm-none">rules</span>
                      <a
                        className="d-none d-sm-inline"
                        href="/rules"
                        onClick={handleOpenRules}
                      >
                        rules
                      </a>{' '}
                      that include standards of behaviour that apply to
                      everyone.
                    </p>
                  </div>
                  <div className="tw:grid-col-4 d-block d-sm-none">
                    <Button
                      render={<a href="/rules" onClick={handleOpenRules} />}
                    >
                      Read rules
                    </Button>
                  </div>
                </div>
                <div className="form-group">
                  <label
                    className="tw:sm:grid-col-4 control-label"
                    htmlFor="acquisitionStory"
                  >
                    How did you hear about us?
                  </label>
                  <div className="tw:sm:grid-col-8">
                    <Input
                      type="text"
                      id="acquisitionStory"
                      name="acquisitionStory"
                      fieldSize="lg"
                      maxLength={500}
                    />
                  </div>
                </div>
                <fieldset aria-label={t('Hospitality exchange experience')}>
                  {[
                    {
                      id: 'hostingExperience',
                      question: t(
                        'How much experience do you have hosting people you haven’t met before?',
                      ),
                      value: hostingExperience,
                      setValue: setHostingExperience,
                    },
                    {
                      id: 'stayingExperience',
                      question: t(
                        'How much experience do you have staying with people you haven’t met before?',
                      ),
                      value: stayingExperience,
                      setValue: setStayingExperience,
                    },
                  ].map(({ id, question, value, setValue }) => (
                    <div className="form-group" key={id}>
                      <label
                        className="tw:sm:grid-col-4 control-label"
                        htmlFor={id}
                      >
                        {question}
                      </label>
                      <div className="tw:sm:grid-col-8">
                        <Select
                          id={id}
                          name={id}
                          fieldSize="lg"
                          className="tw:appearance-auto"
                          value={value}
                          onChange={event => setValue(event.target.value)}
                        >
                          <option value="">
                            {t('Select an answer (optional)')}
                          </option>
                          {signupExperienceLevels.map(level => (
                            <option key={level} value={level}>
                              {experienceLabels[level]}
                            </option>
                          ))}
                        </Select>
                      </div>
                    </div>
                  ))}
                </fieldset>
                <div className="text-center signup-next">
                  <div aria-live="polite">
                    {incompleteField && !usernamePending && (
                      <a
                        href={`#${incompleteField.id}`}
                        onClick={event => {
                          event.preventDefault();
                          document.getElementById(incompleteField.id)?.focus();
                        }}
                      >
                        {incompleteField.message}
                      </a>
                    )}
                  </div>
                  <br />
                  <Button
                    intent="primary"
                    size="lg"
                    type="submit"
                    disabled={!isStepOneValid || isLoading}
                  >
                    {usernamePending
                      ? 'Checking username…'
                      : isStepOneValid
                        ? 'Next'
                        : 'Please fill in the form'}
                  </Button>
                  <br />
                  <br />
                </div>
              </div>
            </div>
          )}

          {step === 2 && (
            <div className="signup-form-step">
              <div className="tw:grid-offset-1 tw:grid-col-10 tw:sm:grid-offset-2 tw:sm:grid-col-8 tw:md:grid-offset-3 tw:md:grid-col-6 tw:lg:grid-offset-4 tw:lg:grid-col-4 signup-tribe-suggestions">
                {tribe?._id && (
                  <SignupTribePanel
                    circles={circles}
                    tribe={tribe}
                    user={user || undefined}
                    onMembershipUpdated={handleMembershipUpdated}
                  />
                )}
                {visibleSuggestedTribes.length > 0 && tribe?._id && (
                  <p className="lead text-center">
                    Other suggested circles for you
                  </p>
                )}
                {visibleSuggestedTribes.length > 0 && !tribe && (
                  <p className="lead text-center">
                    Do you want to join any Circles?
                  </p>
                )}
                <p className="text-center">
                  Circles help you find likeminded members and tell others what
                  you&apos;re interested in. There&apos;s no need to join any,
                  and if unsure you can always join them later.
                </p>
                {visibleSuggestedTribes.length > 0 && (
                  <ul className="list-unstyled tribe-suggestions-list">
                    {visibleSuggestedTribes.map(suggestedTribe => (
                      <li key={suggestedTribe._id}>
                        <SignupTribePanel
                          circles={circles}
                          tribe={suggestedTribe}
                          user={user || undefined}
                          onMembershipUpdated={handleMembershipUpdated}
                        />
                      </li>
                    ))}
                  </ul>
                )}
                <div className="text-center">
                  <Button
                    className="center-block"
                    type="button"
                    disabled={
                      suggestedTribesLimit >= suggestedTribes.length ||
                      suggestedTribes.length === 0
                    }
                    onClick={() =>
                      setSuggestedTribesLimit(current => current + 3)
                    }
                  >
                    Show more circles
                  </Button>
                  <br />
                </div>
                <div className="text-center form-group">
                  <br />
                  <br />
                  <Button
                    intent="primary"
                    size="lg"
                    type="button"
                    disabled={isLoading}
                    onClick={() => setStep(3)}
                  >
                    Next
                  </Button>
                  <Button
                    size="lg"
                    type="button"
                    disabled={isLoading}
                    onClick={() => setStep(3)}
                  >
                    Skip
                  </Button>
                  <br />
                  <br />
                </div>
              </div>
            </div>
          )}

          {step === 3 && user && (
            <div className="signup-form-step">
              <div className="tw:grid-offset-2 tw:grid-col-8 tw:md:grid-offset-4 tw:md:grid-col-4 text-center">
                <h3>Welcome to Trustroots!</h3>
                <br />
                <p className="lead">
                  We sent you an email to <strong>{user.email}</strong> with
                  further instructions.
                  <br />
                  <br />
                  If you don&apos;t see this email in your inbox within 15
                  minutes, look for it in your junk mail folder. If you find it
                  there, please mark it as &quot;Not Junk&quot;.
                </p>
                <p>
                  <Button
                    intent="primary"
                    size="lg"
                    render={<a href="/profile/edit" />}
                    id="signup-edit"
                  >
                    Fill your profile
                  </Button>
                </p>
              </div>
            </div>
          )}
        </div>

        {step === 1 && (
          <div className="tw:grid-row">
            <div className="text-center tw:grid-offset-2 tw:grid-col-8 tw:md:grid-offset-4 tw:md:grid-col-4">
              <br />
              <br />
              Already have an account? <a href="/signin">Login</a>
              <br />
              <br />
              <p className="tw:block tw:sm:hidden">
                <Button variant="link" render={<a href="/" />}>
                  About Trustroots
                </Button>
              </p>
            </div>
          </div>
        )}
      </form>
    </section>
  );
}
