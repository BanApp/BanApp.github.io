export const topics = [
  { slug: 'silicon', name: 'Silicon Engineering', short: 'SI', description: 'Pre- and post-silicon validation, bring-up, and hardware/software integration.' },
  { slug: 'architecture', name: 'Computer Architecture', short: 'ARCH', description: 'Architectural concepts, ISA, CPU pipelines, memory hierarchies, caches, and interconnects.' },
  { slug: 'embedded', name: 'Embedded Software', short: 'FW', description: 'Firmware and driver implementation, MMIO, interrupts, DMA, and device recovery.' },
  { slug: 'operating-systems', name: 'Operating Systems', short: 'OS', description: 'Operating system theory: processes, scheduling, synchronization, and memory management.' },
  { slug: 'debugging', name: 'System Debugging', short: 'DBG', description: 'Debugging cases, tracing, root-cause analysis, and reproducible validation.' },
  { slug: 'ai-hardware', name: 'AI Hardware', short: 'AI', description: 'Accelerator architectures, parallel computing, and efficient inference.' }
];
export const allTopics = [...topics, { slug: 'meta', name: 'Notebook', short: 'NOTE', description: 'About this notebook and its contents.' }];
export const topicName = (slug: string) => allTopics.find(t => t.slug === slug)?.name ?? (slug === 'meta' ? 'Notebook' : slug);
