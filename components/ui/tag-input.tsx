"use client"

import { useState, KeyboardEvent } from "react"
import { X } from "lucide-react"
import { Input } from "@/components/ui/input"
import { Badge } from "@/components/ui/badge"
import { cn } from "@/lib/utils"

interface TagInputProps {
    value: string[] // Array of tags
    onChange: (tags: string[]) => void
    label?: string
    placeholder?: string
    className?: string
}

export function TagInput({ value, onChange, label, placeholder, className }: TagInputProps) {
    const [inputValue, setInputValue] = useState("")

    const handleKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
        if (e.key === "Enter" || e.key === ",") {
            e.preventDefault()
            addTag()
        } else if (e.key === "Backspace" && !inputValue && value.length > 0) {
            // Remove last tag on backspace if input is empty
            removeTag(value.length - 1)
        }
    }

    const addTag = () => {
        const trimmed = inputValue.trim().toLowerCase()
        if (trimmed && !value.includes(trimmed)) {
            onChange([...value, trimmed])
            setInputValue("")
        }
    }

    const removeTag = (index: number) => {
        onChange(value.filter((_, i) => i !== index))
    }

    return (
        <div className={cn("flex min-h-11 flex-wrap items-center gap-1.5 rounded-xl border border-input bg-background p-2 focus-within:border-ring", className)}>
            {value.map((tag, index) => (
                <Badge
                    key={index}
                    variant="secondary"
                    className="max-w-full min-w-0 gap-1.5 rounded-full bg-muted py-1 pl-2.5 pr-1 text-xs text-foreground"
                >
                    <span className="min-w-0 truncate" title={tag}>{tag}</span>
                    <button
                        type="button"
                        aria-label={`Remove ${tag}`}
                        onClick={() => removeTag(index)}
                        className="shrink-0 rounded-full p-0.5 text-muted-foreground hover:text-foreground"
                    >
                        <X className="w-3 h-3" />
                    </button>
                </Badge>
            ))}
            <Input
                aria-label={label}
                value={inputValue}
                onChange={(e) => setInputValue(e.target.value)}
                onKeyDown={handleKeyDown}
                onBlur={addTag}
                placeholder={value.length === 0 ? placeholder : ""}
                className="h-8 min-w-24 flex-1 border-0 bg-transparent px-1 text-sm shadow-none focus-visible:ring-0 dark:bg-transparent"
            />
        </div>
    )
}
