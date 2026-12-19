import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { MemoryRouter } from 'react-router-dom';
import FindMate from '../pages/FindMate';
import * as authContext from '../context/AuthContext';
import * as peerHooks from '../hooks/usePeerMatches';
import { matchService } from '../services/matchService';
import { voiceService } from '../services/voiceService';

vi.mock('react-force-graph-2d', () => ({
  default: () => <div data-testid="force-graph-2d" />,
}));

vi.mock('../context/AuthContext', () => ({
  useAuth: vi.fn(),
}));

vi.mock('../hooks/usePeerMatches', () => ({
  usePeerMatches: vi.fn(),
  useFollowing: vi.fn(),
  useMetadataOptions: vi.fn(),
  useSearchUsers: vi.fn(),
  useFollowUser: vi.fn(),
}));

vi.mock('../services/chatService', () => ({
  chatService: {
    getOrCreateThread: vi.fn(),
  },
}));

vi.mock('../services/voiceService', () => ({
  voiceService: {
    search: vi.fn(),
  },
}));

vi.mock('../services/matchService', () => ({
  matchService: {
    getMatches: vi.fn(),
    sendRequest: vi.fn(),
  },
}));

const mockCurrentUser = {
  uid: 'current-user-uid',
  name: 'Current User',
  email: 'current@example.com',
};

const mockMatches = [
  {
    uid: 'mate-1',
    name: 'Siddharth Rao',
    college: 'IIT Madras',
    department: 'Computer Science',
    year: '3rd Year',
    averageRating: 4.8,
    teaches: ['Data Structures', 'Algorithms', 'Python'],
    sharedSkills: ['Data Structures'],
    photoUrl: '',
    activityScore: 92,
  },
  {
    uid: 'mate-2',
    name: 'Ananya Sharma',
    college: 'BITS Pilani',
    department: 'Electrical Engineering',
    year: '4th Year',
    averageRating: 4.9,
    teaches: ['Calculus', 'Linear Algebra'],
    sharedSkills: ['Calculus'],
    photoUrl: '',
    activityScore: 88,
  },
];

describe('FindMate Component', () => {
  let mockFollowMutateAsync;

  beforeEach(() => {
    vi.clearAllMocks();

    mockFollowMutateAsync = vi.fn().mockResolvedValue({});

    authContext.useAuth.mockReturnValue({
      currentUser: mockCurrentUser,
      user: mockCurrentUser,
    });

    peerHooks.usePeerMatches.mockReturnValue({
      data: { data: mockMatches },
      isLoading: false,
      isError: false,
    });

    peerHooks.useFollowing.mockReturnValue({
      data: { data: [] },
      isLoading: false,
    });

    peerHooks.useMetadataOptions.mockReturnValue({
      data: {
        colleges: ['IIT Madras', 'BITS Pilani'],
        departments: ['Computer Science', 'Electrical Engineering'],
        skills: ['Data Structures', 'Calculus'],
      },
      isLoading: false,
    });

    peerHooks.useSearchUsers.mockImplementation((query) => {
      if (query && query.toLowerCase().includes('calculus')) {
        return {
          data: { data: [mockMatches[1]] },
          isLoading: false,
        };
      }
      return {
        data: { data: [] },
        isLoading: false,
      };
    });

    peerHooks.useFollowUser.mockReturnValue({
      mutateAsync: mockFollowMutateAsync,
      isPending: false,
    });
  });

  const renderComponent = () =>
    render(
      <MemoryRouter>
        <FindMate />
      </MemoryRouter>,
    );

  it('renders peer match cards with user details, rating, and skills', () => {
    renderComponent();

    // Verify main header
    expect(screen.getByRole('heading', { level: 1, name: /find a mate/i })).toBeInTheDocument();
    expect(screen.getByText(/discover peers who can help you grow/i)).toBeInTheDocument();

    // Verify peer names render
    expect(screen.getByText('Siddharth Rao')).toBeInTheDocument();
    expect(screen.getByText('Ananya Sharma')).toBeInTheDocument();

    // Verify colleges / departments render
    expect(screen.getByText(/IIT Madras/i)).toBeInTheDocument();
    expect(screen.getByText(/BITS Pilani/i)).toBeInTheDocument();

    // Verify ratings render
    expect(screen.getByText('4.8')).toBeInTheDocument();
    expect(screen.getByText('4.9')).toBeInTheDocument();

    // Verify skill tags render
    expect(screen.getByText('Data Structures')).toBeInTheDocument();
    expect(screen.getByText('Calculus')).toBeInTheDocument();

    // Verify follow buttons render
    const followButtons = screen.getAllByRole('button', { name: /^follow$/i });
    expect(followButtons.length).toBeGreaterThanOrEqual(2);
  });

  it('handles search input text and filters peer matches', async () => {
    renderComponent();

    const searchInput = screen.getByPlaceholderText(/search by voice, topic, name, college, or department\.\.\./i);
    expect(searchInput).toBeInTheDocument();

    // Type "Calculus" and submit form
    fireEvent.change(searchInput, { target: { value: 'Calculus' } });
    expect(searchInput.value).toBe('Calculus');

    fireEvent.submit(searchInput.closest('form'));

    // Should query useSearchUsers with "Calculus"
    await waitFor(() => {
      expect(peerHooks.useSearchUsers).toHaveBeenCalledWith('Calculus');
    });

    // Should display matching searched peer
    await waitFor(() => {
      expect(screen.getByText('Ananya Sharma')).toBeInTheDocument();
    });
  });

  it('shows inline status feedback instead of window.alert when following a peer', async () => {
    const alertSpy = vi.spyOn(window, 'alert').mockImplementation(() => {});
    renderComponent();

    fireEvent.click(screen.getAllByRole('button', { name: /^follow$/i })[0]);

    await waitFor(() => {
      expect(mockFollowMutateAsync).toHaveBeenCalledWith('mate-1');
    });
    expect(await screen.findByRole('status')).toHaveTextContent('Successfully followed user!');
    expect(alertSpy).not.toHaveBeenCalled();
    alertSpy.mockRestore();
  });

  it('clears stale voice search results when applying filters', async () => {
    voiceService.search.mockResolvedValue({
      data: {
        transcript: 'graphs',
        detectedSkill: 'Graphs',
        matches: [{ uid: 'voice-mate', name: 'Vikram Voice', college: 'IIT Madras', teaches: ['Graphs'] }],
      },
    });
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: { getUserMedia: vi.fn().mockResolvedValue({ getTracks: () => [{ stop: vi.fn() }] }) },
    });
    const originalMediaRecorder = globalThis.MediaRecorder;
    globalThis.MediaRecorder = class {
      static isTypeSupported() { return true; }
      mimeType = 'audio/webm';
      start() { this.state = 'recording'; }
      stop() {
        this.state = 'inactive';
        this.ondataavailable?.({ data: new Blob(['audio'], { type: 'audio/webm' }) });
        this.onstop?.();
      }
    };

    try {
      renderComponent();
      fireEvent.click(screen.getByRole('button', { name: /start voice search recording/i }));
      fireEvent.click(await screen.findByRole('button', { name: /stop voice recording/i }));
      expect(await screen.findByText('Vikram Voice')).toBeInTheDocument();

      fireEvent.click(screen.getByRole('button', { name: /show filters/i }));
      fireEvent.click(screen.getByRole('button', { name: /apply filters/i }));

      await waitFor(() => expect(screen.queryByText('Vikram Voice')).not.toBeInTheDocument());
      expect(screen.getByText('Siddharth Rao')).toBeInTheDocument();
    } finally {
      globalThis.MediaRecorder = originalMediaRecorder;
    }
  });

  it('loads additional match pages when hasMore is true', async () => {
    peerHooks.usePeerMatches.mockReturnValue({
      data: { data: mockMatches, offset: 0, limit: 2, hasMore: true },
      isLoading: false,
      isError: false,
    });
    matchService.getMatches.mockResolvedValue({
      data: [mockMatches[0], { uid: 'mate-3', name: 'Kabir Mehta', college: 'NIT Surathkal', teaches: ['OS'] }],
      offset: 2,
      limit: 2,
      hasMore: false,
    });

    renderComponent();
    fireEvent.click(screen.getByRole('button', { name: /load more/i }));

    await waitFor(() => expect(matchService.getMatches).toHaveBeenCalledWith(
      'current-user-uid',
      expect.objectContaining({ offset: 2 }),
    ));
    expect(await screen.findByText('Kabir Mehta')).toBeInTheDocument();
    expect(screen.getAllByText('Siddharth Rao')).toHaveLength(1);
    expect(screen.queryByRole('button', { name: /load more/i })).not.toBeInTheDocument();
  });
});
