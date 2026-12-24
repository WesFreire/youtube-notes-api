export type PublicUser = { id: string; email: string };

export type SessionLogin = {
  user: PublicUser;
  access_token: string;
  rawRefresh: string;
};

export type RefreshResult =
  | { rotate: true; user: PublicUser; access_token: string; rawRefresh: string }
  | { rotate: false; user: PublicUser; access_token: string };
