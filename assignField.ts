function assignIfPresent<K extends string>(
  key: K,
  value: any,
  options?: { defaultIfEmpty?: any; transform?: (v: any) => any },
): Partial<Record<K, any>> {
  const transform = options?.transform ?? ((v: any) => String(v));

  if (value === undefined || value === null || value === "") {
    if (options && options.defaultIfEmpty !== undefined) {
      return { [key]: transform(options.defaultIfEmpty) } as Partial<
        Record<K, any>
      >;
    }
    return {} as Partial<Record<K, any>>;
  }

  const v = transform(value);
  return { [key]: v } as Partial<Record<K, any>>;
}

//   ...assignIfPresent("capitalAdeudado", infoSapItem.saldo_total, { defaultIfEmpty: "0" }),
