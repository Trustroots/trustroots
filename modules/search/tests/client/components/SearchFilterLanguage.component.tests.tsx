import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';

import '@/config/client/i18n';
import { AuthProvider } from '@/modules/core/client/react-app/auth';
import SearchFilterLanguage from '@/modules/search/client/components/SearchFilterLanguage.component';
import type LanguageSelect from '@/modules/core/client/components/LanguageSelect';

type ChangeHandler = React.ComponentProps<
  typeof SearchFilterLanguage
>['onChangeLanguages'];

vi.mock('@/modules/core/client/components/LanguageSelect', () => {
  function MockLanguageSelect(
    props: React.ComponentProps<typeof LanguageSelect> & {
      'aria-labelledby'?: string;
    },
  ) {
    return (
      <button
        aria-labelledby={props['aria-labelledby']}
        data-placeholder={props.placeholder}
        data-selected={props.selectedLanguages?.join(',')}
        data-exclude-deprecated={Boolean(props.excludeDeprecated)}
        onClick={() => props.onChangeLanguages?.(['es', 'de'])}
        type="button"
      >
        Language filter
      </button>
    );
  }

  return { default: MockLanguageSelect };
});

function renderPicker(languages: string[], selected: string[]) {
  const onChangeLanguages = vi.fn();
  const picker = (codes: string[]) => (
    <AuthProvider initialUser={{ languages }}>
      <SearchFilterLanguage
        onChangeLanguages={onChangeLanguages}
        preSelectedLanguages={codes}
      />
    </AuthProvider>
  );
  const { rerender } = render(picker(selected));
  return {
    onChangeLanguages,
    setSelection: (codes: string[]) => rerender(picker(codes)),
    toggle: screen.getByRole('checkbox', {
      name: 'Show only members who speak one of my languages',
    }),
  };
}

describe('<SearchFilterLanguage />', () => {
  it('connects the language picker to the search filter heading and callback', () => {
    const onChangeLanguages =
      vi.fn<
        (...args: Parameters<ChangeHandler>) => ReturnType<ChangeHandler>
      >();

    render(
      <SearchFilterLanguage
        onChangeLanguages={onChangeLanguages}
        preSelectedLanguages={['en', 'fr']}
      />,
      { wrapper: AuthProvider },
    );

    expect(
      screen.getByRole('heading', { name: 'Spoken languages' }),
    ).toHaveAttribute('id', 'filter-languages');

    expect(screen.queryByRole('checkbox')).not.toBeInTheDocument();
    const filter = screen.getByRole('button', { name: 'Spoken languages' });
    expect(filter).toHaveAttribute('data-selected', 'en,fr');
    expect(filter).toHaveAttribute('data-exclude-deprecated', 'false');
    expect(filter).toHaveAttribute(
      'data-placeholder',
      expect.stringContaining('Select languages'),
    );

    fireEvent.click(filter);

    expect(onChangeLanguages).toHaveBeenCalledWith(['es', 'de']);
  });

  it('selects and clears profile languages and follows manual edits', () => {
    const { toggle, setSelection, onChangeLanguages } = renderPicker(
      ['ita', 'srp'],
      ['eng', 'ita'],
    );
    expect(toggle).not.toBeChecked();
    fireEvent.click(toggle);
    expect(onChangeLanguages).toHaveBeenLastCalledWith(['ita', 'srp']);

    setSelection(['srp', 'ita']);
    expect(toggle).toBeChecked();
    fireEvent.click(toggle);
    expect(onChangeLanguages).toHaveBeenLastCalledWith([]);

    setSelection(['ita', 'srp', 'eng']);
    expect(toggle).not.toBeChecked();
  });

  it('ignores duplicate codes in the profile and the selection', () => {
    const { toggle, setSelection, onChangeLanguages } = renderPicker(
      ['eng', 'eng'],
      ['eng', 'ita'],
    );
    expect(toggle).not.toBeChecked();
    fireEvent.click(toggle);
    expect(onChangeLanguages).toHaveBeenCalledWith(['eng']);

    setSelection(['eng']);
    expect(toggle).toBeChecked();
    setSelection(['eng', 'eng']);
    expect(toggle).toBeChecked();
    const filter = screen.getByRole('button', { name: 'Spoken languages' });
    expect(filter).toHaveAttribute('data-selected', 'eng');
  });
});
