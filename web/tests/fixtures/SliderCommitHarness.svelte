<script lang="ts">
  import Slider from '../../src/lib/components/Slider.svelte'
  import { sliderCommit } from '../../src/lib/slider-commit.svelte'

  let { onCommit }: { onCommit: (value: number) => void } = $props()
  let value = $state(20)
  const pending = sliderCommit(100, (next) => {
    value = next
    onCommit(next)
  })
</script>

<Slider
  label="Brightness"
  value={pending.dragging ?? value}
  step={5}
  oninput={pending.input}
/>
