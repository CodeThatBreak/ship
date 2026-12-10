import { queryOptions } from '@tanstack/react-query';
import { queryKeys } from '@/constants/queryKeys';
import { fetchJson } from '@/hooks/fetchJson';
import type { EditorRepoChoice, EditorTaskChoice, EditorTaskProvider } from '@/types/templateEditor';

type ReposPayload = { repos?: EditorRepoChoice[] };

const loadRepoChoices = async (): Promise<EditorRepoChoice[]> => {
  const payload = await fetchJson<ReposPayload>('/api/repos');
  return (payload.repos ?? []).map(r => ({
    id: r.id,
    name: r.name,
    localPath: r.localPath ?? null,
  }));
};

export const repoChoicesQueryOptions = () =>
  queryOptions({
    queryKey: queryKeys.repoChoices,
    queryFn: loadRepoChoices,
  });

export const fetchRepoChoices = loadRepoChoices;

type TaskProvidersPayload = { providers?: EditorTaskProvider[] };

const loadTaskProviders = async (): Promise<EditorTaskProvider[]> => {
  const payload = await fetchJson<TaskProvidersPayload>('/api/tasks/providers');
  return payload.providers ?? [];
};

export const taskProvidersQueryOptions = () =>
  queryOptions({
    queryKey: queryKeys.taskProviders,
    queryFn: loadTaskProviders,
  });

export const fetchTaskProviders = loadTaskProviders;

type TasksPayload = { tasks?: EditorTaskChoice[] };

const loadTaskChoices = async (): Promise<EditorTaskChoice[]> => {
  const payload = await fetchJson<TasksPayload>('/api/tasks');
  return (payload.tasks ?? []).map(t => ({
    id: t.id,
    key: t.key,
    summary: t.summary ?? '',
    type: t.type ?? '',
  }));
};

export const taskChoicesQueryOptions = () =>
  queryOptions({
    queryKey: queryKeys.taskChoices,
    queryFn: loadTaskChoices,
  });

export const fetchTaskChoices = loadTaskChoices;
