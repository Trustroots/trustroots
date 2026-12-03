import { api } from '@trustroots/core/http-client';
import type { Network } from '../../../users/shared/network-connections';

export interface CurrentNetworkConnection {
  network: Network;
  identifier: string;
}

export interface NetworkConnectionChange {
  network: Network;
  oldIdentifier: string | null;
  newIdentifier: string | null;
  changedAt: string | null;
  initial: boolean;
}

export interface MemberNetworkConnectionsPage {
  current: CurrentNetworkConnection[];
  history: NetworkConnectionChange[];
  page: number;
  hasNextPage: boolean;
}

export interface NetworkConnectionMember {
  _id: string;
  username: string;
  displayName: string;
  identifier: string;
  current: boolean;
}

export interface NetworkConnectionSearchPage {
  members: NetworkConnectionMember[];
  page: number;
  hasNextPage: boolean;
}

export async function getMemberNetworkConnections(
  memberId: string,
  page = 1,
): Promise<MemberNetworkConnectionsPage> {
  return api.get<MemberNetworkConnectionsPage>(
    `/api/admin/network-connections/${encodeURIComponent(memberId)}`,
    { params: { page } },
  );
}

export async function searchNetworkConnections(
  network: Network,
  identifier: string,
  page = 1,
): Promise<NetworkConnectionSearchPage> {
  return api.post<NetworkConnectionSearchPage>(
    '/api/admin/network-connections',
    { network, identifier, page },
  );
}
