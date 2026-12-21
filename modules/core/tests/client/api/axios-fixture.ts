import axios from 'axios';

// Import this fixture before the API under test so its HTTP client uses the mock.
vi.mock('axios', async () => await import('./axios.mock'));

export const axiosMock = vi.mocked(axios);

afterEach(() => {
  vi.clearAllMocks();
});
