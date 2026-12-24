'use client';

import { useState } from 'react';
import { deferredComponent } from '@/lib/deferred-component';

interface EnterpriseContactModalProps {
  open: boolean;
  onClose: () => void;
}

const Modal = deferredComponent<EnterpriseContactModalProps>(() =>
  import('./enterprise-contact-modal').then((m) => m.EnterpriseContactModal)
);

/** Loads the contact form the first time it opens, then keeps it mounted. */
export function EnterpriseContactModal(props: EnterpriseContactModalProps) {
  const [everOpened, setEverOpened] = useState(props.open);
  if (props.open && !everOpened) setEverOpened(true);

  return everOpened ? <Modal {...props} /> : null;
}
