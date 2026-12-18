import { TextInput, type TextInputProps } from "@astryxdesign/core/TextInput";
import { useState, type InputHTMLAttributes } from "react";

type Props = Omit<TextInputProps, "value"> &
  Pick<InputHTMLAttributes<HTMLInputElement>, "required" | "maxLength" | "minLength" | "pattern"> & {
    initialValue?: string;
    value?: string;
  };

// Astryx controls its value. Keep native constraints and the HTML name on its
// input so existing browser validation and FormData submissions still work.
export function FormTextInput({ initialValue = "", value, onChange, required, ...props }: Props) {
  const [draft, setDraft] = useState(initialValue);
  return (
    <TextInput
      {...props}
      {...{ required }}
      isRequired={required}
      value={value ?? draft}
      onChange={(next, event) => {
        if (value === undefined) setDraft(next);
        onChange?.(next, event);
      }}
    />
  );
}
