import { useMutation, useQuery } from "@tanstack/react-query";
import type { UseQueryOptions, UseMutationOptions } from "@tanstack/react-query";
import { customFetch } from "./custom-fetch";
import type { ErrorType } from "./custom-fetch";
import type {
  BoardResult,
  ResultHistoryResponse,
  SubmitResultRequest,
  TournamentResultsResponse,
} from "./generated/api.schemas";

export const getTournamentResultsQueryKey = (id: string) =>
  [`/api/tournaments/${id}/results`] as const;

export const getTournamentResults = async (id: string): Promise<TournamentResultsResponse> =>
  customFetch<TournamentResultsResponse>(`/api/tournaments/${id}/results`, { method: "GET" });

export const useGetTournamentResults = <TData = TournamentResultsResponse, TError = ErrorType<unknown>>(
  id: string,
  options?: { query?: UseQueryOptions<TournamentResultsResponse, TError, TData> },
) => {
  const { query: queryOptions } = options ?? {};
  return useQuery<TournamentResultsResponse, TError, TData>({
    queryKey: getTournamentResultsQueryKey(id),
    queryFn: () => getTournamentResults(id),
    enabled: !!id,
    ...queryOptions,
  });
};

export const submitTournamentResult = async (
  id: string,
  data: SubmitResultRequest,
): Promise<BoardResult> =>
  customFetch<BoardResult>(`/api/tournaments/${id}/results`, {
    method: "POST",
    body: JSON.stringify(data),
  });

export const useSubmitTournamentResult = <TError = ErrorType<unknown>>(options?: {
  mutation?: UseMutationOptions<BoardResult, TError, { id: string; data: SubmitResultRequest }>;
}) => {
  const { mutation: mutationOptions } = options ?? {};
  return useMutation<BoardResult, TError, { id: string; data: SubmitResultRequest }>({
    mutationFn: ({ id, data }) => submitTournamentResult(id, data),
    ...mutationOptions,
  });
};

export const deleteTournamentResult = async (id: string, resultId: string): Promise<{ success: boolean }> =>
  customFetch<{ success: boolean }>(`/api/tournaments/${id}/results/${resultId}`, {
    method: "DELETE",
  });

export const useDeleteTournamentResult = <TError = ErrorType<unknown>>(options?: {
  mutation?: UseMutationOptions<{ success: boolean }, TError, { id: string; resultId: string }>;
}) => {
  const { mutation: mutationOptions } = options ?? {};
  return useMutation<{ success: boolean }, TError, { id: string; resultId: string }>({
    mutationFn: ({ id, resultId }) => deleteTournamentResult(id, resultId),
    ...mutationOptions,
  });
};

export const getResultHistoryQueryKey = (id: string, resultId: string) =>
  [`/api/tournaments/${id}/results/${resultId}/history`] as const;

export const getResultHistory = async (
  id: string,
  resultId: string,
): Promise<ResultHistoryResponse> =>
  customFetch<ResultHistoryResponse>(
    `/api/tournaments/${id}/results/${resultId}/history`,
    { method: "GET" },
  );

export const useGetResultHistory = <
  TData = ResultHistoryResponse,
  TError = ErrorType<unknown>,
>(
  id: string,
  resultId: string | null | undefined,
  options?: { query?: UseQueryOptions<ResultHistoryResponse, TError, TData> },
) => {
  const { query: queryOptions } = options ?? {};
  return useQuery<ResultHistoryResponse, TError, TData>({
    queryKey: getResultHistoryQueryKey(id, resultId ?? ""),
    queryFn: () => getResultHistory(id, resultId!),
    enabled: !!id && !!resultId,
    ...queryOptions,
  });
};
