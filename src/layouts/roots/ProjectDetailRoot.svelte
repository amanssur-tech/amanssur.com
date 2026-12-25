<script lang="ts">
  import RootBase from '../RootBase.svelte';
  import ProjectDetail from '../../wrappers/ProjectDetail.svelte';
  import type { Lang } from '../../lib/i18n';
  import type { ProjectMeta } from '../../content/projects/metadata';

  export let lang: Lang = 'en';
  export let projectMeta: ProjectMeta | undefined = undefined;
  export let bodyHtmlByLang: Record<Lang, string> = { en: '', de: '', 'fa-AF': '' };
</script>

<RootBase {lang}>
  <ProjectDetail {projectMeta} {bodyHtmlByLang} />
</RootBase>
