import { useQuery } from "@tanstack/react-query";
import type { UseQueryOptions } from "@tanstack/react-query";
import { customFetch } from "./custom-fetch";
import type { ErrorType } from "./custom-fetch";
import type { TournamentStandingsResponse } from "./generated/api.schemas";

export const getTournamentStandingsQueryKey = (id: string) =>
  [`/api/tournaments/${id}/standings`] as const;

export const getTournamentStandings = async (
  id: string,
): Promise<TournamentStandingsResponse> =>
  customFetch<TournamentStandingsResponse>(`/api/tournaments/${id}/standings`, {
    method: "GET",
  });

export const useGetTournamentStandings = <
  TData = TournamentStandingsResponse,
  TError = ErrorType<unknown>,
>(
  id: string,
  options?: { query?: UseQueryOptions<TournamentStandingsResponse, TError, TData> },
) => {
  const { query: queryOptions } = options ?? {};
  return useQuery<TournamentStandingsResponse, TError, TData>({
    queryKey: getTournamentStandingsQueryKey(id),
    queryFn: () => getTournamentStandings(id),
    enabled: !!id,
    ...queryOptions,
  });
};
