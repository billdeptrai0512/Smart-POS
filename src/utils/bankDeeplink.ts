// Deep link VietQR: mở app ngân hàng của KHÁCH (bank.deeplink đã có ?app=). Chỉ app autofill=1 mới điền sẵn số tiền + nội dung.
export type BankApp = { appId: string; appName: string; deeplink: string; autofill: number }

export const bankPayUrl = (bank: BankApp, to: { account: string; bankCode: string; amount: number; content: string }) =>
    `${bank.deeplink}&ba=${to.account}@${to.bankCode}&am=${Math.round(to.amount)}&tn=${encodeURIComponent(to.content)}`
