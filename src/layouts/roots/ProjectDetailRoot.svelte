<script lang="ts">
  import RootBase from '../RootBase.svelte';
  import ProjectDetail from '../../wrappers/ProjectDetail.svelte';
  import type { Lang } from '../../lib/i18n';
  import type { ProjectMeta } from '../../content/projects/metadata';
  import type { RelatedArticleSummary } from '../../lib/summaries';

  export let lang: Lang = 'en';
  export let projectMeta: ProjectMeta | undefined = undefined;
  export let bodyHtmlByLang: Record<Lang, string> = { en: '', de: '', 'fa-AF': '' };
  export let relatedProjectSlugs: string[] = [];
  export let relatedArticles: RelatedArticleSummary[] = [];
</script>

<RootBase {lang}>
  <ProjectDetail
    {projectMeta}
    {bodyHtmlByLang}
    {relatedProjectSlugs}
    {relatedArticles}
  />
</RootBase>
