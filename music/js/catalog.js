// =============================================================================
// Your music catalog. Every item is a Spotify link (playlist, album, track or artist).
// To add or change music: copy a link from Spotify (Share -> Copy link) and add a line.
// Titles and cover art are loaded from Spotify automatically; "title" here is a fallback.
// Links that no longer exist on Spotify are hidden automatically.
// =============================================================================

export const CATEGORIES = [
  {
    id: 'trending', name: 'Trending Now', icon: '🔥', color: '#e8115b',
    blurb: 'What India and the world are playing right now',
    items: [
      { url: 'https://open.spotify.com/playlist/37i9dQZEVXbLZ52XmnySJg', title: 'Top 50 – India' },
      { url: 'https://open.spotify.com/playlist/37i9dQZEVXbMDoHDwVN2tF', title: 'Top 50 – Global' },
      { url: 'https://open.spotify.com/playlist/5TEY0Gr78UifknDZR81QAz', title: 'Trending Telugu Songs' },
      { url: 'https://open.spotify.com/playlist/4COLjwHwDJa7K198gsl4M1', title: 'Trending Tamil Songs' },
      { url: 'https://open.spotify.com/playlist/2EKihDDINA3tFlrenoMZ0h', title: 'Hot Hits Hindi' },
      { url: 'https://open.spotify.com/playlist/60VFqibqoyGV5PwIWCtdAK', title: 'Kantara Chapter 1 – All Songs' },
    ],
  },
  {
    id: 'telugu', name: 'Telugu', icon: '🎬', color: '#f59b23',
    blurb: 'Tollywood hits, melodies and evergreen classics',
    items: [
      { url: 'https://open.spotify.com/playlist/5TEY0Gr78UifknDZR81QAz', title: 'Telugu New Songs – Fresh Hits' },
      { url: 'https://open.spotify.com/playlist/0WjVkYO3s7FXvsdPhOKpQR', title: 'Telugu Top Melody Hits' },
      { url: 'https://open.spotify.com/playlist/6w9yXoENbUZawha9wCuW9o', title: 'Telugu Top 1000 – All Time Hits' },
      { url: 'https://open.spotify.com/playlist/6Aj2VGvV7jcJk1CVscu8vE', title: 'Ilayaraja Top Telugu Hits' },
      { url: 'https://open.spotify.com/playlist/5AzQwHGapByXOKvX5pEEZN', title: '90s Telugu Hits' },
    ],
  },
  {
    id: 'tamil', name: 'Tamil', icon: '🥁', color: '#1e90ff',
    blurb: 'Kollywood bangers, viral reels and all-time favourites',
    items: [
      { url: 'https://open.spotify.com/playlist/4COLjwHwDJa7K198gsl4M1', title: 'Trending Tamil Songs' },
      { url: 'https://open.spotify.com/playlist/78oqSgmG7ALavyyi78Q5BL', title: 'Latest Tamil Hits' },
      { url: 'https://open.spotify.com/playlist/4xHneIit9XOLBxOvKNBev3', title: 'Harris Jayaraj Top 100' },
      { url: 'https://open.spotify.com/playlist/3E7NJ4AE8fweSdoOgCQS0w', title: 'Tamil Hits 1990s – 2020s' },
    ],
  },
  {
    id: 'hindi', name: 'Hindi', icon: '🎤', color: '#8d67ab',
    blurb: 'Bollywood chartbusters and Hindi indie',
    items: [
      { url: 'https://open.spotify.com/playlist/2EKihDDINA3tFlrenoMZ0h', title: 'Hot Hits Hindi' },
      { url: 'https://open.spotify.com/playlist/6JqNCjBO2sEuEDxqempzRm', title: 'Hindi Top Hits of All Time' },
      { url: 'https://open.spotify.com/playlist/36gWEreVwautmUVtkYnhdD', title: 'Bollywood & Indie Hits' },
      { url: 'https://open.spotify.com/playlist/37i9dQZEVXbLZ52XmnySJg', title: 'Top 50 – India' },
    ],
  },
  {
    id: 'kannada', name: 'Kannada', icon: '🌺', color: '#148a08',
    blurb: 'Sandalwood blockbusters, indie and Bhava Geethe',
    items: [
      { url: 'https://open.spotify.com/playlist/60VFqibqoyGV5PwIWCtdAK', title: 'Kantara Chapter 1 – All Songs' },
      { url: 'https://open.spotify.com/playlist/7HwpLhX8ArsXcjtQDUkRug', title: 'KGF Chapter 2 – Songs & BGMs' },
      { url: 'https://open.spotify.com/playlist/0xNqxCAwdvJoPqgSOWYl5d', title: 'Sonu Nigam Hits (Kannada)' },
      { url: 'https://open.spotify.com/playlist/4F84GQkcTyY51k5EFrwv6q', title: 'Best of Kannada Indie' },
      { url: 'https://open.spotify.com/playlist/6OUWirx0lelFuYC9DqAaGP', title: 'Kannada Bhava Geethe' },
    ],
  },
  {
    id: 'pop', name: 'Pop', icon: '✨', color: '#dc148c',
    blurb: 'Global pop hits, new releases and throwbacks',
    items: [
      { url: 'https://open.spotify.com/playlist/37i9dQZF1DXcBWIGoYBM5M', title: "Today's Top Hits" },
      { url: 'https://open.spotify.com/playlist/16rOPhKWGiih8YY8RfVJgX', title: 'New Pop Songs' },
      { url: 'https://open.spotify.com/playlist/2gcxUpPanHTb7EuIegHUUF', title: 'Pop Hits 2000s – Now' },
      { url: 'https://open.spotify.com/playlist/0K8DNHMwJaZmERK4FeaAOJ', title: 'Best Pop Hits of All Time' },
    ],
  },
];
