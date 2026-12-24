export const topics = [
  { slug: 'silicon', name: 'Silicon Engineering', short: 'SI', description: 'Pre- and post-silicon validation, bring-up, and hardware/software integration.' },
  { slug: 'architecture', name: 'Computer Architecture', short: 'ARCH', description: 'CPU pipelines, memory hierarchies, caches, and interconnects.' },
  { slug: 'embedded', name: 'Embedded Software', short: 'FW', description: 'Drivers, interrupts, RTOS, timers, DMA, and low-level firmware.' },
  { slug: 'operating-systems', name: 'Operating Systems', short: 'OS', description: 'Scheduling, synchronization, memory management, and system software.' },
  { slug: 'debugging', name: 'System Debugging', short: 'DBG', description: 'Tracing, failure analysis, concurrency, and reproducible validation.' },
  { slug: 'ai-hardware', name: 'AI Hardware', short: 'AI', description: 'Accelerator architectures, parallel computing, and efficient inference.' }
];
export const topicName = (slug: string) => topics.find(t => t.slug === slug)?.name ?? (slug === 'meta' ? 'Notebook' : slug);
