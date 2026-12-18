import type { Transaction } from "./environment.ts";

type Delivery = {
  recipient: string;
  subject?: string;
  kind: "sign-in" | "password-reset" | "invitation";
  sent: boolean;
};

// Delivery acknowledgement is independent from the email provider. Never
// persist the body, the code, an invitation URL or a provider error.
export async function recordDelivery(db: Transaction, delivery: Delivery) {
  try {
    await db.userMailEvent.create({ data: delivery });
  } catch {
    console.error("Could not record user mail delivery");
  }
}

export async function userMail(db: Transaction, subject: string, page: number) {
  const local = subject.startsWith("password:");
  const account = local
    ? await db.passwordAccount.findFirst({ where: { id: subject.slice(9), isAdmin: false }, select: { email: true } })
    : await db.externalAccount.findUnique({ where: { id: subject }, select: { email: true } });
  if (!account) return null;
  const items = await db.userMailEvent.findMany({
    where: { OR: [
      { subject },
      // Invitation links target the local account, not another identity
      // (e.g. SAML) that happens to share the email address.
      ...(local && account.email ? [{ subject: null, recipient: account.email, kind: { in: ["invitation", "sign-in"] } }] : []),
    ] },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }], skip: (page - 1) * 20, take: 21,
    select: { id: true, recipient: true, kind: true, sent: true, createdAt: true },
  });
  return { items: items.slice(0, 20), hasMore: items.length > 20 };
}
