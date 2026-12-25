<script lang="ts">
  import RootBase from '../RootBase.svelte';
  import Projects from '../../wrappers/Projects.svelte';
  import type { Lang } from '../../lib/i18n';
  import type { ProjectSummary } from '../../lib/summaries';

  export let lang: Lang = 'en';
  export let projects: ProjectSummary[] = [];
</script>

<RootBase {lang}>
  <Projects {projects} />
</RootBase>
