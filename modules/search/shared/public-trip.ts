export interface PublicTrip {
  _id: string;
  destination: string;
  arrival: string;
  departure: string;
  user: { username: string; displayName?: string };
  own: boolean;
}
